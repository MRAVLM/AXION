using System.Collections.Concurrent;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading.Channels;

namespace Axion.Host;

/// <summary>
/// Authenticated LAN HTTP server for the AXION mobile web app. It serves the zero-build PWA
/// from the bundled <c>remote/</c> folder, streams host events over SSE, and forwards a small
/// allowlist of protocol methods (never shell access) after a constant-time token check.
/// </summary>
public sealed class RemoteServer : IAsyncDisposable
{
    public const int DefaultPort = 17890;
    private const int MaxHeaderBytes = 64 * 1024;
    private const int MaxBodyBytes = 2 * 1024 * 1024;

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
    };

    private static readonly HashSet<string> WorkspaceMethods = new(StringComparer.Ordinal)
    {
        "workspace.inspect", "git.status", "git.file", "changes.undo_latest", "config.get",
        "browser.status", "diagnostics.system", "turn.run",
    };

    private static readonly Dictionary<string, string> ContentTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        [".html"] = "text/html; charset=utf-8",
        [".js"] = "text/javascript; charset=utf-8",
        [".css"] = "text/css; charset=utf-8",
        [".json"] = "application/json; charset=utf-8",
        [".webmanifest"] = "application/manifest+json; charset=utf-8",
        [".svg"] = "image/svg+xml",
        [".png"] = "image/png",
        [".ico"] = "image/x-icon",
        [".txt"] = "text/plain; charset=utf-8",
        [".woff2"] = "font/woff2",
    };

    private readonly ProtocolServer _host;
    private readonly string _token;
    private readonly int _requestedPort;
    private readonly string? _webRoot;
    private readonly IPAddress _bindAddress;
    private readonly ConcurrentDictionary<long, Channel<string>> _sseClients = new();
    private readonly CancellationTokenSource _cts = new();
    private TcpListener? _listener;
    private Task? _acceptLoop;
    private long _nextClientId;
    private string _workspace = string.Empty;
    private string? _pendingUiId;
    private string? _pendingUiJson;
    private int _disposed;

    public RemoteServer(ProtocolServer host, string token, int port, string? webRoot = null, IPAddress? bindAddress = null)
    {
        _host = host ?? throw new ArgumentNullException(nameof(host));
        if (string.IsNullOrWhiteSpace(token)) throw new ArgumentException("A remote token is required.", nameof(token));
        _token = token;
        _requestedPort = port;
        _webRoot = string.IsNullOrWhiteSpace(webRoot) ? null : webRoot;
        _bindAddress = bindAddress ?? IPAddress.Any;
    }

    public string Workspace => _workspace;

    public void SetWorkspace(string? workspace)
    {
        if (string.IsNullOrWhiteSpace(workspace)) return;
        try { _workspace = Path.TrimEndingDirectorySeparator(Path.GetFullPath(workspace.Trim())); }
        catch { _workspace = workspace.Trim(); }
    }

    public bool IsRunning => _listener is not null;

    public int Port
    {
        get
        {
            if (_listener is not null)
            {
                try { return ((IPEndPoint)_listener.LocalEndpoint).Port; }
                catch { /* listener stopped */ }
            }
            return _requestedPort;
        }
    }

    public object GetStatus()
    {
        var port = Port;
        var lan = LanAddresses().Select(ip => $"http://{ip}:{port}/").ToList();
        return new
        {
            enabled = IsRunning,
            port,
            url = $"http://127.0.0.1:{port}/",
            lanUrls = lan,
            token = _token,
            workspace = _workspace,
            clients = _sseClients.Count,
        };
    }

    public static RemoteServer CreateDefault(ProtocolServer host)
    {
        var stateDir = Environment.GetEnvironmentVariable("AXION_REMOTE_STATE_DIR");
        if (string.IsNullOrWhiteSpace(stateDir))
            stateDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AXION");
        var token = Environment.GetEnvironmentVariable("AXION_REMOTE_TOKEN");
        if (string.IsNullOrWhiteSpace(token))
            token = LoadOrCreateToken(stateDir);
        var port = DefaultPort;
        if (int.TryParse(Environment.GetEnvironmentVariable("AXION_REMOTE_PORT"), out var parsed) && parsed is > 0 and <= 65535)
            port = parsed;
        return new RemoteServer(host, token, port, ResolveWebRoot());
    }

    public static string LoadOrCreateToken(string stateDir)
    {
        try
        {
            Directory.CreateDirectory(stateDir);
            var path = Path.Combine(stateDir, "remote-token.txt");
            if (File.Exists(path))
            {
                var existing = File.ReadAllText(path).Trim();
                if (existing.Length >= 16) return existing;
            }
            var token = Base64Url(RandomNumberGenerator.GetBytes(32));
            File.WriteAllText(path, token, new UTF8Encoding(false));
            return token;
        }
        catch
        {
            // A read-only profile still gets a usable per-process token.
            return Base64Url(RandomNumberGenerator.GetBytes(32));
        }
    }

    /// <summary>Locates the bundled <c>remote/</c> web assets (env override, app bundle, or repo).</summary>
    public static string? ResolveWebRoot()
    {
        var env = Environment.GetEnvironmentVariable("AXION_REMOTE_DIR");
        if (!string.IsNullOrWhiteSpace(env) && File.Exists(Path.Combine(env, "index.html")))
            return Path.GetFullPath(env);

        var candidates = new List<string>();
        var baseDir = AppContext.BaseDirectory;
        candidates.Add(Path.Combine(baseDir, "remote"));
        candidates.Add(Path.Combine(baseDir, "..", "remote"));
        var dir = new DirectoryInfo(baseDir);
        for (var i = 0; i < 12 && dir is not null; i++, dir = dir.Parent)
            candidates.Add(Path.Combine(dir.FullName, "remote"));

        foreach (var candidate in candidates)
        {
            try
            {
                if (File.Exists(Path.Combine(candidate, "index.html")))
                    return Path.GetFullPath(candidate);
            }
            catch { /* invalid path candidate */ }
        }
        return null;
    }

    public async Task StartAsync(CancellationToken cancellationToken = default)
    {
        if (_listener is not null) return;
        var listener = new TcpListener(_bindAddress, _requestedPort);
        listener.Start();
        _listener = listener;
        _host.EventEmitted += OnHostEvent;
        _host.UiRequested += OnUiRequested;
        _acceptLoop = Task.Run(() => AcceptLoopAsync(listener, _cts.Token), CancellationToken.None);
        await Task.CompletedTask.ConfigureAwait(false);
    }

    private async Task AcceptLoopAsync(TcpListener listener, CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            TcpClient client;
            try
            {
                client = await listener.AcceptTcpClientAsync(ct).ConfigureAwait(false);
            }
            catch (OperationCanceledException) { break; }
            catch (ObjectDisposedException) { break; }
            catch (SocketException)
            {
                if (ct.IsCancellationRequested) break;
                continue;
            }
            _ = Task.Run(() => HandleClientAsync(client, ct), CancellationToken.None);
        }
    }

    // ------------------------------------------------------------------ host event bridge

    private void OnHostEvent(string type, object? payload)
    {
        if (type is "ui.cancelled" or "ui.resolved")
        {
            try
            {
                var notification = JsonSerializer.SerializeToElement(payload, JsonOptions);
                if (notification.ValueKind == JsonValueKind.Object &&
                    notification.TryGetProperty("id", out var idElement) &&
                    idElement.GetString() is { } clearedId &&
                    string.Equals(clearedId, Volatile.Read(ref _pendingUiId), StringComparison.Ordinal))
                {
                    Interlocked.Exchange(ref _pendingUiJson, null);
                    Interlocked.Exchange(ref _pendingUiId, null);
                }
            }
            catch { /* best-effort cleanup */ }
        }
        Broadcast(JsonSerializer.Serialize(new { type, payload }, JsonOptions));
    }

    private void OnUiRequested(string id, string method, object? parameters)
    {
        var json = JsonSerializer.Serialize(new
        {
            type = "ui.request",
            payload = new { id, method, parameters },
        }, JsonOptions);
        Volatile.Write(ref _pendingUiId, id);
        Volatile.Write(ref _pendingUiJson, json);
        Broadcast(json);
    }

    private void Broadcast(string json)
    {
        foreach (var pair in _sseClients)
        {
            if (!pair.Value.Writer.TryWrite(json))
            {
                // Channel full or completed: the slow client is dropped by the SSE loop on its own.
            }
        }
    }

    // ------------------------------------------------------------------ HTTP handling

    private async Task HandleClientAsync(TcpClient client, CancellationToken ct)
    {
        using (client)
        {
            try
            {
                client.NoDelay = true;
                using var stream = client.GetStream();
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
                timeout.CancelAfter(TimeSpan.FromSeconds(30));
                var request = await ReadRequestAsync(stream, timeout.Token).ConfigureAwait(false);
                if (request is null) return;

                if (request.Method == "OPTIONS")
                {
                    await WriteResponseAsync(stream, 204, "No Content", "text/plain", [], ct).ConfigureAwait(false);
                    return;
                }

                var path = request.Path;
                if (path == "/api/health" && request.Method == "GET")
                {
                    await WriteJsonAsync(stream, 200, new
                    {
                        ok = true,
                        name = "AXION Remote",
                        protocolVersion = ProtocolServer.Version,
                    }, ct).ConfigureAwait(false);
                    return;
                }

                if (path.StartsWith("/api/", StringComparison.Ordinal))
                {
                    var candidate = request.Headers.TryGetValue("authorization", out var authorization) &&
                                    authorization.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase)
                        ? authorization[7..].Trim()
                        : request.Query.TryGetValue("token", out var queryToken) ? queryToken : null;
                    if (!IsAuthorized(candidate))
                    {
                        await WriteJsonAsync(stream, 401, new
                        {
                            ok = false,
                            error = new { code = "AXION_UNAUTHORIZED", message = "Invalid or missing remote token." },
                        }, ct).ConfigureAwait(false);
                        return;
                    }

                    if (path == "/api/events" && request.Method == "GET")
                    {
                        await StreamEventsAsync(stream, ct).ConfigureAwait(false);
                        return;
                    }
                    if (path == "/api/status" && request.Method == "GET")
                    {
                        await WriteJsonAsync(stream, 200, new
                        {
                            ok = true,
                            workspace = _workspace,
                            remote = GetStatus(),
                            host = new { protocolVersion = ProtocolServer.Version, processId = Environment.ProcessId },
                        }, ct).ConfigureAwait(false);
                        return;
                    }
                    if (path == "/api/call" && request.Method == "POST")
                    {
                        await HandleCallAsync(stream, request.Body, ct).ConfigureAwait(false);
                        return;
                    }
                    if (path == "/api/ui" && request.Method == "POST")
                    {
                        await HandleUiResponseAsync(stream, request.Body, ct).ConfigureAwait(false);
                        return;
                    }

                    await WriteJsonAsync(stream, 404, new { ok = false, error = new { code = "AXION_NOT_FOUND", message = "Unknown API route." } }, ct).ConfigureAwait(false);
                    return;
                }

                if (request.Method is not ("GET" or "HEAD"))
                {
                    await WriteJsonAsync(stream, 405, new { ok = false, error = new { code = "AXION_METHOD_NOT_ALLOWED", message = "Method not allowed." } }, ct).ConfigureAwait(false);
                    return;
                }

                await ServeStaticAsync(stream, path, ct).ConfigureAwait(false);
            }
            catch (OperationCanceledException) { }
            catch (IOException) { }
            catch (SocketException) { }
            catch (ObjectDisposedException) { }
            catch (Exception ex)
            {
                Console.Error.WriteLine($"[AxionHost] Remote request failed: {ex.GetType().Name}: {ex.Message}");
            }
        }
    }

    private bool IsAuthorized(string? candidate)
    {
        if (string.IsNullOrEmpty(candidate)) return false;
        var provided = Encoding.UTF8.GetBytes(candidate);
        var expected = Encoding.UTF8.GetBytes(_token);
        return provided.Length == expected.Length && CryptographicOperations.FixedTimeEquals(provided, expected);
    }

    private async Task HandleCallAsync(NetworkStream stream, byte[] body, CancellationToken ct)
    {
        JsonDocument document;
        try { document = JsonDocument.Parse(body); }
        catch (JsonException)
        {
            await WriteJsonAsync(stream, 400, new { ok = false, error = new { code = "AXION_INVALID_JSON", message = "Request body must be JSON." } }, ct).ConfigureAwait(false);
            return;
        }

        using (document)
        {
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object ||
                !root.TryGetProperty("method", out var methodElement) || methodElement.ValueKind != JsonValueKind.String)
            {
                await WriteJsonAsync(stream, 400, new { ok = false, error = new { code = "AXION_INVALID_INPUT", message = "Missing method." } }, ct).ConfigureAwait(false);
                return;
            }

            var method = methodElement.GetString() ?? string.Empty;
            JsonObject parameters;
            try
            {
                parameters = root.TryGetProperty("params", out var paramsElement) && paramsElement.ValueKind == JsonValueKind.Object
                    ? JsonNode.Parse(paramsElement.GetRawText()) as JsonObject ?? new JsonObject()
                    : new JsonObject();
            }
            catch (JsonException)
            {
                parameters = new JsonObject();
            }

            if (WorkspaceMethods.Contains(method))
            {
                // Remote callers never choose a folder: the host injects the workspace that is
                // open on the desktop, regardless of any path the client supplies.
                if (_workspace.Length == 0)
                {
                    await WriteJsonAsync(stream, 200, new
                    {
                        ok = false,
                        error = new { code = "AXION_NO_WORKSPACE", message = "No workspace is open in AXION yet. Open a project on the desktop first." },
                    }, ct).ConfigureAwait(false);
                    return;
                }
                parameters["path"] = _workspace;
            }

            try
            {
                var json = JsonSerializer.SerializeToElement(parameters);
                var result = await _host.InvokeRemoteAsync(method, json, ct).ConfigureAwait(false);
                await WriteJsonAsync(stream, 200, new { ok = true, result }, ct).ConfigureAwait(false);
            }
            catch (RpcException ex)
            {
                await WriteJsonAsync(stream, 200, new { ok = false, error = new { code = ex.Code, message = ex.Message } }, ct).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                await WriteJsonAsync(stream, 200, new { ok = false, error = new { code = "KA_CANCELLED", message = "Cancelled." } }, ct).ConfigureAwait(false);
            }
            catch (Exception ex)
            {
                await WriteJsonAsync(stream, 200, new { ok = false, error = new { code = "KA_INTERNAL", message = ex.Message } }, ct).ConfigureAwait(false);
            }
        }
    }

    private async Task HandleUiResponseAsync(NetworkStream stream, byte[] body, CancellationToken ct)
    {
        try
        {
            using var document = JsonDocument.Parse(body);
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object ||
                !root.TryGetProperty("id", out var idElement) || idElement.ValueKind != JsonValueKind.String)
            {
                await WriteJsonAsync(stream, 400, new { ok = false, error = new { code = "AXION_INVALID_INPUT", message = "Missing UI request id." } }, ct).ConfigureAwait(false);
                return;
            }

            var id = idElement.GetString() ?? string.Empty;
            if (!id.StartsWith("ui-", StringComparison.Ordinal) || id.Length > 64 ||
                !id.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_'))
            {
                await WriteJsonAsync(stream, 400, new { ok = false, error = new { code = "AXION_INVALID_INPUT", message = "Invalid UI request id." } }, ct).ConfigureAwait(false);
                return;
            }

            var result = root.TryGetProperty("result", out var resultElement) ? resultElement.Clone() : default;
            var handled = _host.RespondUi(id, result);
            if (handled && string.Equals(id, Volatile.Read(ref _pendingUiId), StringComparison.Ordinal))
            {
                Interlocked.Exchange(ref _pendingUiJson, null);
                Interlocked.Exchange(ref _pendingUiId, null);
            }
            await WriteJsonAsync(stream, 200, new { ok = true, handled }, ct).ConfigureAwait(false);
        }
        catch (JsonException)
        {
            await WriteJsonAsync(stream, 400, new { ok = false, error = new { code = "AXION_INVALID_JSON", message = "Request body must be JSON." } }, ct).ConfigureAwait(false);
        }
    }

    private async Task StreamEventsAsync(NetworkStream stream, CancellationToken ct)
    {
        var channel = Channel.CreateBounded<string>(new BoundedChannelOptions(512)
        {
            SingleReader = true,
            SingleWriter = false,
            FullMode = BoundedChannelFullMode.DropOldest,
        });
        var id = Interlocked.Increment(ref _nextClientId);
        _sseClients[id] = channel;
        try
        {
            var headers = BuildHeaders(200, "OK", "text/event-stream; charset=utf-8",
                "Cache-Control: no-cache, no-transform\r\nConnection: keep-alive\r\nX-Accel-Buffering: no\r\n\r\n");
            await WriteAsciiAsync(stream, headers, ct).ConfigureAwait(false);
            await WriteAsciiAsync(stream, ": connected\n\n", ct).ConfigureAwait(false);

            var pending = Volatile.Read(ref _pendingUiJson);
            if (!string.IsNullOrEmpty(pending))
                await WriteAsciiAsync(stream, $"data: {pending}\n\n", ct).ConfigureAwait(false);

            using var linked = CancellationTokenSource.CreateLinkedTokenSource(ct, _cts.Token);
            while (!linked.IsCancellationRequested)
            {
                string? payload;
                try
                {
                    payload = await channel.Reader.ReadAsync(linked.Token).AsTask()
                        .WaitAsync(TimeSpan.FromSeconds(15), linked.Token).ConfigureAwait(false);
                }
                catch (TimeoutException)
                {
                    await WriteAsciiAsync(stream, ": ping\n\n", linked.Token).ConfigureAwait(false);
                    continue;
                }
                catch (ChannelClosedException) { break; }
                catch (OperationCanceledException) { break; }
                if (payload is null) break;
                await WriteAsciiAsync(stream, $"data: {payload}\n\n", linked.Token).ConfigureAwait(false);
            }
        }
        catch (IOException) { }
        catch (SocketException) { }
        catch (ObjectDisposedException) { }
        catch (OperationCanceledException) { }
        finally
        {
            _sseClients.TryRemove(id, out _);
            channel.Writer.TryComplete();
        }
    }

    private async Task ServeStaticAsync(NetworkStream stream, string path, CancellationToken ct)
    {
        var name = path == "/" || path.Length == 0 ? "index.html" : path.TrimStart('/');
        if (name.Length == 0 || name.Length > 128 || name.Contains("..", StringComparison.Ordinal) ||
            name.Contains('/') || name.Contains('\\') || name.Contains('%'))
        {
            await WriteJsonAsync(stream, 404, new { ok = false, error = new { code = "AXION_NOT_FOUND", message = "Not found." } }, ct).ConfigureAwait(false);
            return;
        }

        if (name.Equals("favicon.ico", StringComparison.OrdinalIgnoreCase))
        {
            await WriteResponseAsync(stream, 204, "No Content", "image/x-icon", [], ct).ConfigureAwait(false);
            return;
        }

        byte[] content;
        var contentType = ContentTypes.TryGetValue(Path.GetExtension(name), out var mapped) ? mapped : "application/octet-stream";
        var fullPath = _webRoot is null ? null : Path.Combine(_webRoot, name);
        if (fullPath is not null && File.Exists(fullPath))
        {
            try { content = await File.ReadAllBytesAsync(fullPath, ct).ConfigureAwait(false); }
            catch (IOException)
            {
                await WriteJsonAsync(stream, 404, new { ok = false, error = new { code = "AXION_NOT_FOUND", message = "Not found." } }, ct).ConfigureAwait(false);
                return;
            }
        }
        else if (name == "index.html")
        {
            contentType = "text/html; charset=utf-8";
            content = Encoding.UTF8.GetBytes("""
                <!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
                <title>AXION Remote</title>
                <body style="font-family:system-ui;background:#0b1020;color:#e6edf7;padding:32px">
                <h1>AXION Remote</h1>
                <p>The remote web app assets were not found next to the runtime host. Reinstall AXION or set <code>AXION_REMOTE_DIR</code> to the <code>remote</code> folder.</p>
                </body>
                """);
        }
        else
        {
            await WriteJsonAsync(stream, 404, new { ok = false, error = new { code = "AXION_NOT_FOUND", message = "Not found." } }, ct).ConfigureAwait(false);
            return;
        }

        await WriteResponseAsync(stream, 200, "OK", contentType, content, ct).ConfigureAwait(false);
    }

    // ------------------------------------------------------------------ HTTP plumbing

    private sealed record HttpRequest(
        string Method,
        string Path,
        Dictionary<string, string> Query,
        Dictionary<string, string> Headers,
        byte[] Body);

    private static async Task<HttpRequest?> ReadRequestAsync(NetworkStream stream, CancellationToken ct)
    {
        var buffer = new byte[8192];
        var collected = new MemoryStream();
        var headerEnd = -1;
        while (headerEnd < 0)
        {
            var read = await stream.ReadAsync(buffer, ct).ConfigureAwait(false);
            if (read <= 0) return null;
            collected.Write(buffer, 0, read);
            if (collected.Length > MaxHeaderBytes) return null;
            headerEnd = FindHeaderEnd(collected.GetBuffer(), (int)collected.Length);
        }

        var all = collected.ToArray();
        var headerText = Encoding.ASCII.GetString(all, 0, headerEnd);
        var lines = headerText.Split("\r\n", StringSplitOptions.None);
        if (lines.Length == 0) return null;
        var requestLine = lines[0].Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (requestLine.Length < 2) return null;
        var method = requestLine[0].ToUpperInvariant();
        var target = requestLine[1];
        var queryIndex = target.IndexOf('?');
        var path = queryIndex >= 0 ? target[..queryIndex] : target;
        var rawQuery = queryIndex >= 0 ? target[(queryIndex + 1)..] : string.Empty;

        var headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        for (var i = 1; i < lines.Length; i++)
        {
            var colon = lines[i].IndexOf(':');
            if (colon <= 0) continue;
            var key = lines[i][..colon].Trim();
            var value = lines[i][(colon + 1)..].Trim();
            if (key.Length > 0) headers[key] = value;
        }

        var bodyStart = headerEnd + 4;
        var available = Math.Max(all.Length - bodyStart, 0);
        byte[] body;
        if (headers.TryGetValue("transfer-encoding", out var transferEncoding) &&
            transferEncoding.Contains("chunked", StringComparison.OrdinalIgnoreCase))
        {
            var chunked = await ReadChunkedBodyAsync(new BufferedStreamReader(stream, all, bodyStart, available), ct).ConfigureAwait(false);
            if (chunked is null) return null;
            body = chunked;
        }
        else
        {
            var contentLength = 0;
            if (headers.TryGetValue("content-length", out var lengthText))
            {
                if (!int.TryParse(lengthText, out contentLength) || contentLength < 0 || contentLength > MaxBodyBytes)
                    return null;
            }

            body = new byte[contentLength];
            if (available > 0) Buffer.BlockCopy(all, bodyStart, body, 0, Math.Min(available, contentLength));
            var have = Math.Min(available, contentLength);
            while (have < contentLength)
            {
                var read = await stream.ReadAsync(body.AsMemory(have, contentLength - have), ct).ConfigureAwait(false);
                if (read <= 0) break;
                have += read;
            }
        }

        return new HttpRequest(method, path, ParseQuery(rawQuery), headers, body);
    }

    private static async Task<byte[]?> ReadChunkedBodyAsync(BufferedStreamReader reader, CancellationToken ct)
    {
        using var body = new MemoryStream();
        while (true)
        {
            var sizeLine = await reader.ReadLineAsync(ct).ConfigureAwait(false);
            if (sizeLine is null) return null;
            var semi = sizeLine.IndexOf(';');
            if (semi >= 0) sizeLine = sizeLine[..semi];
            if (!int.TryParse(sizeLine.Trim(), System.Globalization.NumberStyles.HexNumber, System.Globalization.CultureInfo.InvariantCulture, out var size) ||
                size < 0 || body.Length + size > MaxBodyBytes)
                return null;
            if (size == 0)
            {
                while (true)
                {
                    var trailer = await reader.ReadLineAsync(ct).ConfigureAwait(false);
                    if (trailer is null) return null;
                    if (trailer.Length == 0) return body.ToArray();
                }
            }

            var data = await reader.ReadExactAsync(size, ct).ConfigureAwait(false);
            if (data is null) return null;
            body.Write(data, 0, size);
            if (await reader.ReadLineAsync(ct).ConfigureAwait(false) is null) return null;
        }
    }

    /// <summary>Reads lines and exact byte counts across a prefetched header buffer and the live socket.</summary>
    private sealed class BufferedStreamReader
    {
        private readonly Stream _stream;
        private readonly byte[] _chunk = new byte[8192];
        private byte[] _buffer;
        private int _pos;
        private int _len;

        public BufferedStreamReader(Stream stream, byte[] initial, int offset, int count)
        {
            _stream = stream;
            _buffer = initial;
            _pos = offset;
            _len = offset + count;
        }

        private async ValueTask<int> ReadByteAsync(CancellationToken ct)
        {
            if (_pos >= _len)
            {
                var read = await _stream.ReadAsync(_chunk, ct).ConfigureAwait(false);
                if (read <= 0) return -1;
                _buffer = _chunk;
                _pos = 0;
                _len = read;
            }
            return _buffer[_pos++];
        }

        public async Task<string?> ReadLineAsync(CancellationToken ct)
        {
            var line = new StringBuilder();
            while (true)
            {
                var b = await ReadByteAsync(ct).ConfigureAwait(false);
                if (b < 0) return line.Length == 0 ? null : line.ToString();
                if (b == '\n')
                {
                    if (line.Length > 0 && line[^1] == '\r') line.Length--;
                    return line.ToString();
                }
                if (line.Length > MaxHeaderBytes) return null;
                line.Append((char)b);
            }
        }

        public async Task<byte[]?> ReadExactAsync(int count, CancellationToken ct)
        {
            var result = new byte[count];
            var written = 0;
            while (written < count)
            {
                if (_pos >= _len)
                {
                    var read = await _stream.ReadAsync(_chunk, ct).ConfigureAwait(false);
                    if (read <= 0) return null;
                    _buffer = _chunk;
                    _pos = 0;
                    _len = read;
                }
                var take = Math.Min(count - written, _len - _pos);
                Buffer.BlockCopy(_buffer, _pos, result, written, take);
                _pos += take;
                written += take;
            }
            return result;
        }
    }

    private static int FindHeaderEnd(byte[] buffer, int length)
    {
        for (var i = 0; i + 3 < length; i++)
        {
            if (buffer[i] == '\r' && buffer[i + 1] == '\n' && buffer[i + 2] == '\r' && buffer[i + 3] == '\n')
                return i;
        }
        return -1;
    }

    private static Dictionary<string, string> ParseQuery(string raw)
    {
        var result = new Dictionary<string, string>(StringComparer.Ordinal);
        if (string.IsNullOrEmpty(raw)) return result;
        foreach (var pair in raw.Split('&', StringSplitOptions.RemoveEmptyEntries))
        {
            var index = pair.IndexOf('=');
            var key = index >= 0 ? pair[..index] : pair;
            var value = index >= 0 ? pair[(index + 1)..] : string.Empty;
            try
            {
                key = Uri.UnescapeDataString(key.Replace('+', ' '));
                value = Uri.UnescapeDataString(value.Replace('+', ' '));
            }
            catch { /* keep raw on malformed escapes */ }
            result[key] = value;
        }
        return result;
    }

    private static string BuildHeaders(int status, string reason, string contentType, string extra = "")
        => $"HTTP/1.1 {status} {reason}\r\n" +
           $"Content-Type: {contentType}\r\n" +
           "Access-Control-Allow-Origin: *\r\n" +
           "Access-Control-Allow-Headers: authorization, content-type\r\n" +
           "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n" +
           "X-Content-Type-Options: nosniff\r\n" +
           "Referrer-Policy: no-referrer\r\n" +
           extra;

    private static async Task WriteResponseAsync(NetworkStream stream, int status, string reason, string contentType, byte[] body, CancellationToken ct)
    {
        var headers = BuildHeaders(status, reason, contentType, $"Content-Length: {body.Length}\r\nConnection: close\r\n\r\n");
        await WriteAsciiAsync(stream, headers, ct).ConfigureAwait(false);
        if (body.Length > 0) await stream.WriteAsync(body, ct).ConfigureAwait(false);
        await stream.FlushAsync(ct).ConfigureAwait(false);
    }

    private static Task WriteJsonAsync(NetworkStream stream, int status, object payload, CancellationToken ct)
    {
        var body = JsonSerializer.SerializeToUtf8Bytes(payload, JsonOptions);
        return WriteResponseAsync(stream, status, ReasonPhrase(status), "application/json; charset=utf-8", body, ct);
    }

    private static async Task WriteAsciiAsync(NetworkStream stream, string text, CancellationToken ct)
    {
        var bytes = Encoding.ASCII.GetBytes(text);
        await stream.WriteAsync(bytes, ct).ConfigureAwait(false);
        await stream.FlushAsync(ct).ConfigureAwait(false);
    }

    private static string ReasonPhrase(int status) => status switch
    {
        200 => "OK",
        204 => "No Content",
        400 => "Bad Request",
        401 => "Unauthorized",
        404 => "Not Found",
        405 => "Method Not Allowed",
        500 => "Internal Server Error",
        _ => "OK",
    };

    private static string Base64Url(byte[] bytes)
        => Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    private static IReadOnlyList<string> LanAddresses()
    {
        var result = new List<string>();
        try
        {
            foreach (var nic in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (nic.OperationalStatus != OperationalStatus.Up) continue;
                if (nic.NetworkInterfaceType is NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel) continue;
                foreach (var unicast in nic.GetIPProperties().UnicastAddresses)
                {
                    if (unicast.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                    var ip = unicast.Address.ToString();
                    if (IPAddress.IsLoopback(unicast.Address) || ip.StartsWith("169.254.", StringComparison.Ordinal)) continue;
                    if (!result.Contains(ip)) result.Add(ip);
                }
            }
        }
        catch { /* network enumeration is best-effort */ }
        return result;
    }

    public async ValueTask DisposeAsync()
    {
        if (Interlocked.Exchange(ref _disposed, 1) != 0) return;
        _host.EventEmitted -= OnHostEvent;
        _host.UiRequested -= OnUiRequested;
        _cts.Cancel();
        try { _listener?.Stop(); } catch { }
        _listener = null;
        foreach (var pair in _sseClients) pair.Value.Writer.TryComplete();
        _sseClients.Clear();
        if (_acceptLoop is not null)
        {
            try { await _acceptLoop.WaitAsync(TimeSpan.FromSeconds(2)).ConfigureAwait(false); }
            catch { }
        }
        _cts.Dispose();
    }
}
