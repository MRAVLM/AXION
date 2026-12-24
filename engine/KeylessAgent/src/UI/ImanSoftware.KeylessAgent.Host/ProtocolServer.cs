using System.Collections.Concurrent;
using System.Diagnostics;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using ImanSoftware.KeylessAgent.Abstractions.Models;
using ImanSoftware.KeylessAgent.Abstractions.Models.Agent;
using ImanSoftware.KeylessAgent.Abstractions.Models.Configuration;
using ImanSoftware.KeylessAgent.Abstractions.Models.Enums;
using ImanSoftware.KeylessAgent.Abstractions.Services;
using ImanSoftware.KeylessAgent.Core.Factory;
using ImanSoftware.KeylessAgent.Core.Implementation.Browser;
using ImanSoftware.KeylessAgent.Core.Implementation.Chat;
using ImanSoftware.KeylessAgent.Core.Implementation.Workspace;
using ImanSoftware.Outcomes;

namespace Axion.Host;

/// <summary>
/// The AXION runtime adapter. Speaks newline-delimited JSON-RPC over stdin/stdout and forwards
/// every agent turn to the existing KeylessAgent Core. Nothing in this class executes workspace
/// commands or file edits itself: those always stay behind Core's policies and sandbox.
/// </summary>
public sealed class ProtocolServer : IAsyncDisposable
{
    /// <summary>Protocol version announced to the desktop client.</summary>
    public const string Version = "1";

    private const int MaxFileTextBytes = 384 * 1024;
    private const int MaxRequestChars = 200_000;

    private static readonly HashSet<string> AllowedMethods = new(StringComparer.Ordinal)
    {
        "host.ping", "host.shutdown", "workspace.inspect", "git.status", "git.file",
        "changes.undo_latest", "config.get", "config.set_approval_mode", "config.set_browser",
        "browser.status", "browser.launch", "browser.show", "browser.hide", "browser.close",
        "diagnostics.system", "diagnostics.chat", "turn.run", "turn.cancel", "remote.status",
        "config.set_openai", "config.validate_openai",
        "config.set_anthropic", "config.validate_anthropic",
    };

    /// <summary>Methods the authenticated mobile/remote server may invoke.</summary>
    private static readonly HashSet<string> RemoteMethods = new(StringComparer.Ordinal)
    {
        "workspace.inspect", "git.status", "git.file", "changes.undo_latest", "config.get",
        "browser.status", "diagnostics.system", "turn.run", "turn.cancel", "remote.status",
        "config.validate_openai", "config.validate_anthropic",
    };

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        WriteIndented = false,
        Converters = { new JsonStringEnumConverter() },
    };

    private readonly TextReader _input;
    private readonly TextWriter _output;
    private readonly Func<string, bool, IAgentLoop> _loopFactory;
    private readonly SemaphoreSlim _writeGate = new(1, 1);
    private readonly SemaphoreSlim _turnGate = new(1, 1);
    private readonly object _stateLock = new();
    private readonly ConcurrentDictionary<string, TaskCompletionSource<JsonElement>> _pendingUi = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, string> _pendingUiMethods = new(StringComparer.Ordinal);
    private static readonly AsyncLocal<bool> _remoteInvocation = new();
    private readonly ConcurrentDictionary<Task, byte> _handlers = new();
    private readonly Dictionary<string, IAgentLoop> _loops = new(StringComparer.Ordinal);
    private string _currentProvider = "deepseek";
    private readonly SemaphoreSlim _remoteGate = new(1, 1);
    private readonly CancellationTokenSource _shutdownCts = new();
    private RemoteServer? _remote;
    private CancellationTokenSource? _turnCts;
    private string? _turnSessionId;
    private int _nextUiId;
    private int _disposed;

    /// <summary>Raised after every event envelope is written to the desktop protocol stream.</summary>
    public event Action<string, object?>? EventEmitted;

    /// <summary>Raised when the host asks the UI a question (approval, choice, input).</summary>
    public event Action<string, string, object?>? UiRequested;

    /// <summary>Creates a protocol server over arbitrary streams (used by the executable and tests).</summary>
    public ProtocolServer(TextReader input, TextWriter output, Func<string, bool, IAgentLoop>? loopFactory = null)
    {
        _input = input ?? throw new ArgumentNullException(nameof(input));
        _output = output ?? throw new ArgumentNullException(nameof(output));
        _loopFactory = loopFactory ?? DefaultLoopFactory;
    }

    private IAgentLoop DefaultLoopFactory(string workspaceRoot, bool verbose)
    {
        var loggerFactory = verbose ? KeylessAgentServiceFactory.CreateFileLoggerFactory(workspaceRoot) : null;
        if (string.Equals(_currentProvider, "openai", StringComparison.OrdinalIgnoreCase))
        {
            var config = LoadConfigForLoop(workspaceRoot);
            var o = config.OpenAI;
            return KeylessAgentServiceFactory.CreateAgentLoop(new OpenAIChatProvider(o.ApiKey, o.Model, o.BaseUrl, loggerFactory), loggerFactory);
        }
        if (string.Equals(_currentProvider, "anthropic", StringComparison.OrdinalIgnoreCase))
        {
            var config = LoadConfigForLoop(workspaceRoot);
            var a = config.Anthropic;
            return KeylessAgentServiceFactory.CreateAgentLoop(new AnthropicChatProvider(a.ApiKey, a.Model, a.BaseUrl, loggerFactory), loggerFactory);
        }
        return KeylessAgentServiceFactory.CreateAgentLoop(loggerFactory);
    }

    private KeylessOptions LoadConfigForLoop(string workspaceRoot)
    {
        var outcome = LoadConfigAsync(workspaceRoot, createIfMissing: false, CancellationToken.None).GetAwaiter().GetResult();
        return outcome.IsSuccess ? outcome.Data : KeylessOptions.CreateDefault();
    }

    /// <summary>Runs the read loop until stdin closes or host.shutdown is received.</summary>
    public async Task RunAsync(CancellationToken cancellationToken = default)
    {
        using var linked = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken, _shutdownCts.Token);
        var ct = linked.Token;

        await EmitAsync("host.ready", ProbeHost(), ct).ConfigureAwait(false);

        try
        {
            while (!ct.IsCancellationRequested)
            {
                string? line;
                try
                {
                    line = await _input.ReadLineAsync().WaitAsync(ct).ConfigureAwait(false);
                }
                catch (OperationCanceledException)
                {
                    break;
                }

                if (line is null)
                    break;
                if (string.IsNullOrWhiteSpace(line))
                    continue;

                JsonElement root;
                try
                {
                    using var document = JsonDocument.Parse(line);
                    root = document.RootElement.Clone();
                }
                catch (JsonException ex)
                {
                    await WriteErrorAsync(null, "AXION_INVALID_JSON", $"Malformed protocol line: {ex.Message}", ct).ConfigureAwait(false);
                    continue;
                }

                var handler = Task.Run(() => HandleIncomingAsync(root, ct), CancellationToken.None);
                _handlers.TryAdd(handler, 0);
                _ = handler.ContinueWith(completed => _handlers.TryRemove(completed, out _), TaskScheduler.Default);
            }
        }
        finally
        {
            CancelActiveTurn("Host is shutting down.");
            var pending = _handlers.Keys.ToArray();
            if (pending.Length > 0)
            {
                try { await Task.WhenAll(pending).WaitAsync(TimeSpan.FromSeconds(5)).ConfigureAwait(false); }
                catch { /* the client is gone */ }
            }
        }
    }

    private async Task HandleIncomingAsync(JsonElement root, CancellationToken ct)
    {
        if (root.ValueKind != JsonValueKind.Object)
        {
            await WriteErrorAsync(null, "AXION_INVALID_INPUT", "A protocol message must be a JSON object.", ct).ConfigureAwait(false);
            return;
        }

        if (root.TryGetProperty("method", out var methodElement) && methodElement.ValueKind == JsonValueKind.String)
        {
            await HandleRequestAsync(root, ct).ConfigureAwait(false);
            return;
        }

        if (root.TryGetProperty("id", out var idElement))
        {
            var id = IdToString(idElement);
            if (id is not null && _pendingUi.TryRemove(id, out var pending))
            {
                _pendingUiMethods.TryRemove(id, out var resolvedMethod);
                pending.TrySetResult(root.TryGetProperty("result", out var result) ? result.Clone() : default);
                _ = EmitUiResolvedAsync(id, resolvedMethod);
            }
        }
    }

    private async Task HandleRequestAsync(JsonElement root, CancellationToken ct)
    {
        var id = root.TryGetProperty("id", out var idElement) ? IdToString(idElement) : null;
        if (id is null)
        {
            await WriteErrorAsync(null, "AXION_INVALID_INPUT", "A request needs an id.", ct).ConfigureAwait(false);
            return;
        }

        var method = root.GetProperty("method").GetString() ?? string.Empty;
        if (!AllowedMethods.Contains(method))
        {
            await WriteErrorAsync(id, "AXION_UNKNOWN_METHOD", $"Unknown method: {method}", ct).ConfigureAwait(false);
            return;
        }

        var parameters = root.TryGetProperty("params", out var paramsElement) && paramsElement.ValueKind == JsonValueKind.Object
            ? paramsElement : default;

        try
        {
            var result = await DispatchAsync(method, parameters, ct).ConfigureAwait(false);
            await WriteResultAsync(id, result, ct).ConfigureAwait(false);
        }
        catch (RpcException ex)
        {
            await WriteErrorAsync(id, ex.Code, ex.Message, ct).ConfigureAwait(false);
        }
        catch (OperationCanceledException)
        {
            await WriteErrorAsync(id, ErrorCodes.Cancelled, "Cancelled.", ct).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine($"[AxionHost] {method} failed: {ex.GetType().Name}: {ex.Message}");
            await WriteErrorAsync(id, "KA_INTERNAL", ex.Message, ct).ConfigureAwait(false);
        }
    }

    private async Task<object?> DispatchAsync(string method, JsonElement p, CancellationToken ct)
    {
        return method switch
        {
            "host.ping" => ProbeHost(),
            "host.shutdown" => ScheduleShutdown(),
            "workspace.inspect" => await WorkspaceInspectAsync(p, ct).ConfigureAwait(false),
            "git.status" => await GitStatusAsync(p, ct).ConfigureAwait(false),
            "git.file" => await GitFileAsync(p, ct).ConfigureAwait(false),
            "changes.undo_latest" => await UndoLatestAsync(p, ct).ConfigureAwait(false),
            "config.get" => await GetRedactedConfigAsync(RequireWorkspace(p), ct).ConfigureAwait(false),
            "config.set_approval_mode" => await SetApprovalModeAsync(p, ct).ConfigureAwait(false),
            "config.set_browser" => await SetBrowserOptionsAsync(p, ct).ConfigureAwait(false),
            "config.set_openai" => await SetProviderOptionsAsync(p, "OpenAI", ct).ConfigureAwait(false),
            "config.validate_openai" => await ValidateOpenAIAsync(p, ct).ConfigureAwait(false),
            "config.set_anthropic" => await SetProviderOptionsAsync(p, "Anthropic", ct).ConfigureAwait(false),
            "config.validate_anthropic" => await ValidateAnthropicAsync(p, ct).ConfigureAwait(false),
            "browser.status" => await BrowserStatusAsync(p, ct).ConfigureAwait(false),
            "browser.launch" => await BrowserLaunchAsync(p, ct).ConfigureAwait(false),
            "browser.show" => await BrowserWindowAsync(p, "show", ct).ConfigureAwait(false),
            "browser.hide" => await BrowserWindowAsync(p, "hide", ct).ConfigureAwait(false),
            "browser.close" => await BrowserWindowAsync(p, "close", ct).ConfigureAwait(false),
            "diagnostics.system" => await SystemDiagnosticsAsync(p, ct).ConfigureAwait(false),
            "diagnostics.chat" => await ChatDiagnosticsAsync(p, ct).ConfigureAwait(false),
            "turn.run" => await TurnRunAsync(p, ct).ConfigureAwait(false),
            "turn.cancel" => CancelTurn(p),
            "remote.status" => await RemoteStatusAsync(p, ct).ConfigureAwait(false),
            _ => throw new RpcException("AXION_UNKNOWN_METHOD", $"Unknown method: {method}"),
        };
    }

    // ------------------------------------------------------------------ host

    private static object ProbeHost()
    {
        var version = Assembly.GetExecutingAssembly().GetName().Version?.ToString(3) ?? "0.0.0";
        return new
        {
            name = "AXION Runtime Host",
            hostVersion = version,
            protocolVersion = Version,
            engine = "KeylessAgent Core",
            engineVersion = typeof(KeylessAgentServiceFactory).Assembly.GetName().Version?.ToString(3) ?? "unknown",
            dotnetVersion = Environment.Version.ToString(),
            os = RuntimeInformation.OSDescription,
            architecture = RuntimeInformation.ProcessArchitecture.ToString(),
            processId = Environment.ProcessId,
            is64Bit = Environment.Is64BitProcess,
            capabilities = new
            {
                realAgentLoop = true,
                fakeChat = false,
                attachments = false,
                streamingReply = false,
                approvalCallbacks = true,
                choices = true,
                dryRun = true,
                pace = true,
                undoBackup = true,
                backups = true,
                gitFileDiff = true,
                browserLaunch = true,
                browserDiagnostics = true,
                remote = true,
                sessionHistoryFromEngine = false,
            },
        };
    }

    private object ScheduleShutdown()
    {
        _ = Task.Run(async () =>
        {
            await Task.Delay(80).ConfigureAwait(false);
            CancelActiveTurn("Host is shutting down.");
            _shutdownCts.Cancel();
        });
        return new { ok = true };
    }

    private static string? IdToString(JsonElement id) => id.ValueKind switch
    {
        JsonValueKind.String => id.GetString(),
        JsonValueKind.Number => id.GetRawText(),
        _ => null,
    };

    // ------------------------------------------------------------------ workspace / git

    private static string RequireWorkspace(JsonElement p)
    {
        var raw = RequireString(p, "path").Trim();
        if (raw.Length == 0 || raw.Length > 2048)
            throw new RpcException("AXION_INVALID_WORKSPACE", "The workspace path is missing or too long.");
        string full;
        try
        {
            full = Path.GetFullPath(raw);
        }
        catch (Exception ex) when (ex is ArgumentException or NotSupportedException or PathTooLongException)
        {
            throw new RpcException("AXION_INVALID_WORKSPACE", $"Invalid workspace path: {ex.Message}");
        }

        if (!Directory.Exists(full))
            throw new RpcException("AXION_WORKSPACE_NOT_FOUND", $"Workspace folder not found: {full}");
        return Path.TrimEndingDirectorySeparator(full);
    }

    private async Task<KeylessOptions> LoadConfigAsync(string workspace, bool createIfMissing, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        var configPath = Path.Combine(workspace, "keyless.json");
        if (!File.Exists(configPath) && !createIfMissing)
            return KeylessOptions.CreateDefault();

        var service = KeylessAgentServiceFactory.CreateConfigurationService();
        var outcome = await service.LoadAsync(workspace).ConfigureAwait(false);
        ct.ThrowIfCancellationRequested();
        if (!outcome.IsSuccess || outcome.Data is null)
            throw new RpcException(outcome.Error?.Code ?? ErrorCodes.ConfigurationInvalid, outcome.Error?.Message ?? "Could not load keyless.json.");
        return outcome.Data;
    }

    private async Task<KeylessOptions> GetRedactedConfigAsync(string workspace, CancellationToken ct)
    {
        var config = await LoadConfigAsync(workspace, createIfMissing: false, ct).ConfigureAwait(false);
        var maskedOpenAi = string.IsNullOrWhiteSpace(config.OpenAI.ApiKey) ? string.Empty : "***";
        var maskedAnthropic = string.IsNullOrWhiteSpace(config.Anthropic.ApiKey) ? string.Empty : "***";
        return config with
        {
            OpenAI = config.OpenAI with { ApiKey = maskedOpenAi },
            Anthropic = config.Anthropic with { ApiKey = maskedAnthropic },
        };
    }

    private async Task<object?> WorkspaceInspectAsync(JsonElement p, CancellationToken ct)
    {
        var path = RequireWorkspace(p);
        var config = await LoadConfigAsync(path, createIfMissing: false, ct).ConfigureAwait(false);

        var caps = await KeylessAgentServiceFactory.CreateWorkspaceInspector().InspectAsync(path, config.Git, ct).ConfigureAwait(false);
        var git = await KeylessAgentServiceFactory.CreateGitService().GetRepositoryInfoAsync(path).ConfigureAwait(false);

        IReadOnlyDictionary<string, ToolStatus> tools;
        try
        {
            tools = await KeylessAgentServiceFactory.CreateEnvironmentTools().GetToolsCachedAsync(path, false, ct).ConfigureAwait(false);
        }
        catch
        {
            tools = new Dictionary<string, ToolStatus>();
        }

        var sessionOutcome = await KeylessAgentServiceFactory.CreateSessionStore().LoadAsync(path).ConfigureAwait(false);
        var backupDir = Path.Combine(path, ".agent", "backups");
        var backupBatches = Directory.Exists(backupDir)
            ? Directory.GetDirectories(backupDir).Select(Path.GetFileName).Where(n => !string.IsNullOrEmpty(n)).OrderByDescending(n => n, StringComparer.Ordinal).ToList()
            : [];

        return new
        {
            path,
            name = Path.GetFileName(path),
            config,
            capabilities = caps.IsSuccess && caps.Data is not null
                ? new
                {
                    gitInstalled = caps.Data.GitInstalled,
                    isRepository = caps.Data.IsRepository,
                    currentBranch = caps.Data.CurrentBranch,
                    isAgentBranch = caps.Data.IsAgentBranch,
                    noGitMode = caps.Data.NoGitMode,
                }
                : null,
            capabilitiesError = caps.IsSuccess ? null : caps.Error?.Message,
            git = git.IsSuccess && git.Data is not null
                ? new { isRepository = git.Data.IsRepository, repositoryRoot = git.Data.RepositoryRoot, currentBranch = git.Data.CurrentBranch, isDirty = git.Data.IsDirty }
                : new { isRepository = false, repositoryRoot = (string?)null, currentBranch = string.Empty, isDirty = false },
            gitError = git.IsSuccess ? null : git.Error?.Message,
            tools = tools.Values.OrderBy(t => ToolOrder(t.Tool))
                .Select(t => new { tool = t.Tool, state = t.State, version = t.Version, command = t.Command, checkedAtUtc = t.CheckedAtUtc }).ToList(),
            session = sessionOutcome.IsSuccess && sessionOutcome.Data is not null
                ? new
                {
                    exists = true,
                    turn = sessionOutcome.Data.Turn,
                    branch = sessionOutcome.Data.Branch,
                    lastActivityUtc = sessionOutcome.Data.LastActivityUtc,
                    createdAtUtc = sessionOutcome.Data.CreatedAtUtc,
                    agentChangedPaths = (IReadOnlyList<string>)(sessionOutcome.Data.AgentChangedPaths ?? Array.Empty<string>()),
                }
                : new { exists = false, turn = 0, branch = string.Empty, lastActivityUtc = string.Empty, createdAtUtc = string.Empty, agentChangedPaths = (IReadOnlyList<string>)Array.Empty<string>() },
            backups = new { count = backupBatches.Count, latest = backupBatches.FirstOrDefault(), directory = backupDir },
            configExists = File.Exists(Path.Combine(path, "keyless.json")),
            inspectedAt = UtcNow(),
        };
    }

    private static int ToolOrder(string tool) => tool switch
    {
        "git" => 0, "dotnet" => 1, "node" => 2, "npm" => 3, "python" => 4, "py" => 5, "python3" => 6, _ => 99,
    };

    private async Task<object?> GitStatusAsync(JsonElement p, CancellationToken ct)
    {
        var path = RequireWorkspace(p);
        var git = KeylessAgentServiceFactory.CreateGitService();
        var info = await git.GetRepositoryInfoAsync(path).ConfigureAwait(false);
        if (!info.IsSuccess || info.Data is null)
        {
            return new
            {
                isRepository = false, branch = string.Empty, isDirty = false, repositoryRoot = (string?)null,
                changes = Array.Empty<object>(), error = info.Error?.Message ?? "Git is not available.", checkedAt = UtcNow(),
            };
        }

        var changes = new List<object>();
        string? statusError = null;
        if (info.Data.IsRepository)
        {
            var porcelain = await git.RunStatusPorcelainAsync(path).ConfigureAwait(false);
            if (porcelain.IsSuccess && porcelain.Data is not null)
                changes.AddRange(porcelain.Data.Select(ParsePorcelain).Where(c => c is not null).Select(c => (object)c!));
            else
                statusError = porcelain.Error?.Message ?? "Could not read git status.";
        }

        return new
        {
            isRepository = info.Data.IsRepository,
            branch = info.Data.CurrentBranch,
            isDirty = info.Data.IsDirty,
            repositoryRoot = info.Data.RepositoryRoot,
            changes,
            error = statusError,
            checkedAt = UtcNow(),
        };
    }

    private static PorcelainChange? ParsePorcelain(string line)
    {
        if (line.Length < 4)
            return null;
        var x = line[0];
        var y = line[1];
        var rawPath = line[3..].Trim();
        if (rawPath.Length == 0)
            return null;
        var arrow = rawPath.IndexOf(" -> ", StringComparison.Ordinal);
        if (arrow >= 0)
            rawPath = rawPath[(arrow + 4)..];
        if (rawPath.Length >= 2 && rawPath[0] == '"' && rawPath[^1] == '"')
            rawPath = rawPath[1..^1];
        var status = x == '?' || x == 'A' || y == 'A' ? "added" : x == 'D' || y == 'D' ? "deleted" : "modified";
        return new PorcelainChange(rawPath.Replace('\\', '/'), status, x.ToString() + y.ToString());
    }

    private sealed record PorcelainChange(string Path, string Status, string Code);

    private async Task<object?> GitFileAsync(JsonElement p, CancellationToken ct)
    {
        var path = RequireWorkspace(p);
        var relative = ValidateRelativePath(RequireString(p, "file"));

        var git = KeylessAgentServiceFactory.CreateGitService();
        var porcelain = await git.RunStatusPorcelainAsync(path).ConfigureAwait(false);
        if (!porcelain.IsSuccess || porcelain.Data is null)
            throw new RpcException(porcelain.Error?.Code ?? ErrorCodes.NotAGitRepository, porcelain.Error?.Message ?? "Could not read git status.");

        var change = porcelain.Data.Select(ParsePorcelain).FirstOrDefault(c => c is not null && string.Equals(c!.Path, relative, StringComparison.OrdinalIgnoreCase));
        if (change is null)
            throw new RpcException("AXION_FILE_NOT_CHANGED", $"The file is not in the current change list: {relative}");

        var fullPath = SafeWorkspacePath(path, relative);
        var show = await RunGitCaptureAsync(path, ["show", $"HEAD:{relative}"], ct).ConfigureAwait(false);
        var oldText = show.Ok ? show.Stdout : string.Empty;

        var newText = string.Empty;
        var oldTruncated = false;
        var newTruncated = false;
        var binary = false;
        long sizeBytes = 0;
        if (File.Exists(fullPath))
        {
            var read = await ReadTextCappedAsync(fullPath, ct).ConfigureAwait(false);
            newText = read.Text;
            newTruncated = read.Truncated;
            binary = read.Binary;
            sizeBytes = read.SizeBytes;
        }

        if (Encoding.UTF8.GetByteCount(oldText) > MaxFileTextBytes)
        {
            oldText = TruncateUtf8(oldText, MaxFileTextBytes);
            oldTruncated = true;
        }

        return new { path = relative, status = change.Status, code = change.Code, oldText, newText, oldTruncated, newTruncated, binary, sizeBytes, generatedAt = UtcNow() };
    }

    private static string ValidateRelativePath(string raw)
    {
        var relative = raw.Trim().Replace('\\', '/');
        if (relative.Length == 0 || relative.Length > 512 || relative.StartsWith('/') || Path.IsPathRooted(relative) || relative.Contains('\0') || relative.Contains(':'))
            throw new RpcException("AXION_INVALID_PATH", "The file path must be workspace-relative.");
        var parts = relative.Split('/', StringSplitOptions.None);
        if (parts.Any(part => part.Length == 0 || part == "." || part == ".."))
            throw new RpcException("AXION_INVALID_PATH", "The file path must not contain empty, '.' or '..' segments.");
        if (parts[0].Equals(".git", StringComparison.OrdinalIgnoreCase) || parts[0].Equals(".agent", StringComparison.OrdinalIgnoreCase))
            throw new RpcException("AXION_PATH_FORBIDDEN", "Agent metadata and git internals are not readable from this view.");
        return string.Join('/', parts);
    }

    private static string SafeWorkspacePath(string workspace, string relative)
    {
        var root = Path.TrimEndingDirectorySeparator(Path.GetFullPath(workspace));
        var full = Path.GetFullPath(Path.Combine(root, relative.Replace('/', Path.DirectorySeparatorChar)));
        var comparison = OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
        if (!full.StartsWith(root + Path.DirectorySeparatorChar, comparison))
            throw new RpcException("AXION_PATH_OUTSIDE", "The file resolves outside the workspace.");
        return full;
    }

    private static async Task<(string Text, bool Truncated, bool Binary, long SizeBytes)> ReadTextCappedAsync(string fullPath, CancellationToken ct)
    {
        await using var stream = new FileStream(fullPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 8192, useAsync: true);
        var length = stream.Length;
        var take = (int)Math.Min(length, MaxFileTextBytes + 1);
        var buffer = new byte[take];
        var offset = 0;
        while (offset < take)
        {
            var read = await stream.ReadAsync(buffer.AsMemory(offset, take - offset), ct).ConfigureAwait(false);
            if (read == 0) break;
            offset += read;
        }

        var binary = Array.IndexOf(buffer, (byte)0, 0, Math.Min(offset, 8000)) >= 0;
        if (binary)
            return (string.Empty, length > MaxFileTextBytes, true, length);
        var truncated = length > MaxFileTextBytes;
        var text = Encoding.UTF8.GetString(buffer, 0, Math.Min(offset, MaxFileTextBytes));
        if (text.Length > 0 && text[0] == '\uFEFF') text = text[1..];
        return (text, truncated, false, length);
    }

    private static string TruncateUtf8(string value, int maxBytes)
    {
        if (Encoding.UTF8.GetByteCount(value) <= maxBytes) return value;
        var bytes = Encoding.UTF8.GetBytes(value);
        return Encoding.UTF8.GetString(bytes, 0, maxBytes);
    }

    private async Task<object?> UndoLatestAsync(JsonElement p, CancellationToken ct)
    {
        var path = RequireWorkspace(p);
        if (!OptBool(p, "confirm").GetValueOrDefault())
            throw new RpcException("AXION_CONFIRMATION_REQUIRED", "Undo needs explicit confirmation.");
        var outcome = await KeylessAgentServiceFactory.CreateBackupService().UndoLatestAsync(path).ConfigureAwait(false);
        ct.ThrowIfCancellationRequested();
        if (!outcome.IsSuccess || outcome.Data is null)
            throw new RpcException(outcome.Error?.Code ?? ErrorCodes.FileNotFound, outcome.Error?.Message ?? "Undo failed.");
        return new { restored = outcome.Data, count = outcome.Data.Count, restoredAt = UtcNow() };
    }

    // ------------------------------------------------------------------ config

    private async Task<object?> SetApprovalModeAsync(JsonElement p, CancellationToken ct)
    {
        var path = RequireWorkspace(p);
        var raw = RequireString(p, "mode");
        if (!Enum.TryParse<ApprovalMode>(raw, ignoreCase: true, out var mode) || !Enum.IsDefined(mode))
            throw new RpcException("AXION_INVALID_INPUT", "Approval mode must be Ask, AutoSafe or Auto.");
        var saved = await KeylessAgentServiceFactory.CreateConfigurationService().SaveApprovalModeAsync(path, mode).ConfigureAwait(false);
        ct.ThrowIfCancellationRequested();
        if (!saved.IsSuccess)
            throw new RpcException(saved.Error?.Code ?? ErrorCodes.ConfigurationInvalid, saved.Error?.Message ?? "Could not save the approval mode.");
        return await LoadConfigAsync(path, createIfMissing: false, ct).ConfigureAwait(false);
    }

    private async Task<object?> SetBrowserOptionsAsync(JsonElement p, CancellationToken ct)
    {
        var path = RequireWorkspace(p);
        _ = await LoadConfigAsync(path, createIfMissing: true, ct).ConfigureAwait(false);
        var configPath = Path.Combine(path, "keyless.json");
        if (new FileInfo(configPath).Length > 1024 * 1024)
            throw new RpcException(ErrorCodes.ConfigurationInvalid, "keyless.json is too large to edit safely.");

        var text = await File.ReadAllTextAsync(configPath, ct).ConfigureAwait(false);
        var root = JsonNode.Parse(text, documentOptions: new JsonDocumentOptions { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true }) as JsonObject
            ?? throw new RpcException(ErrorCodes.ConfigurationInvalid, "keyless.json is not a JSON object.");
        if (!(root["Browser"] is JsonObject browser))
        {
            browser = new JsonObject();
            root["Browser"] = browser;
        }

        var changed = false;
        if (TryOptString(p, "chromePath", out var chromePath) && chromePath is not null)
        {
            var trimmed = chromePath.Trim();
            if (trimmed.Length > 1024) throw new RpcException("AXION_INVALID_INPUT", "The Chrome path is too long.");
            if (trimmed.Length > 0)
            {
                var expanded = Environment.ExpandEnvironmentVariables(trimmed);
                if (!File.Exists(expanded)) throw new RpcException("AXION_INVALID_INPUT", $"Chrome executable not found: {expanded}");
                browser["ChromePath"] = expanded;
            }
            else browser["ChromePath"] = string.Empty;
            changed = true;
        }
        if (OptBool(p, "autoLaunchChrome") is { } autoLaunch) { browser["AutoLaunchChrome"] = autoLaunch; changed = true; }
        if (OptBool(p, "reuseExistingTab") is { } reuse) { browser["ReuseExistingTab"] = reuse; changed = true; }
        if (TryOptString(p, "windowMode", out var windowMode) && windowMode is not null)
        {
            var normalized = windowMode.Trim();
            string[] allowed = ["Offscreen", "Minimized", "TinyCorner", "EdgePeek", "Normal", "Hidden"];
            var match = allowed.FirstOrDefault(value => value.Equals(normalized, StringComparison.OrdinalIgnoreCase))
                ?? throw new RpcException("AXION_INVALID_INPUT", "WindowMode must be one of: Offscreen, Minimized, TinyCorner, EdgePeek, Normal, Hidden.");
            browser["WindowMode"] = match;
            changed = true;
        }
        if (!changed) throw new RpcException("AXION_INVALID_INPUT", "No supported browser setting was supplied.");

        var tempPath = configPath + ".axion.tmp";
        await File.WriteAllTextAsync(tempPath, root.ToJsonString(new JsonSerializerOptions { WriteIndented = true }) + Environment.NewLine, ct).ConfigureAwait(false);
        File.Move(tempPath, configPath, overwrite: true);
        return await LoadConfigAsync(path, createIfMissing: false, ct).ConfigureAwait(false);
    }

    private async Task<object?> SetProviderOptionsAsync(JsonElement p, string section, CancellationToken ct)
    {
        var path = RequireWorkspace(p);
        _ = await LoadConfigAsync(path, createIfMissing: true, ct).ConfigureAwait(false);
        var configPath = Path.Combine(path, "keyless.json");
        if (new FileInfo(configPath).Length > 1024 * 1024)
            throw new RpcException(ErrorCodes.ConfigurationInvalid, "keyless.json is too large to edit safely.");

        var text = await File.ReadAllTextAsync(configPath, ct).ConfigureAwait(false);
        var root = JsonNode.Parse(text, documentOptions: new JsonDocumentOptions { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true }) as JsonObject
            ?? throw new RpcException(ErrorCodes.ConfigurationInvalid, "keyless.json is not a JSON object.");
        if (!(root[section] is JsonObject provider))
        {
            provider = new JsonObject();
            root[section] = provider;
        }

        var changed = false;
        if (TryOptString(p, "apiKey", out var apiKey) && apiKey is not null)
        {
            var trimmed = apiKey.Trim();
            if (trimmed.Length > 4096) throw new RpcException("AXION_INVALID_INPUT", "API key is too long.");
            provider["ApiKey"] = trimmed;
            changed = true;
        }
        if (TryOptString(p, "model", out var model) && model is not null)
        {
            var trimmed = model.Trim();
            if (trimmed.Length > 256) throw new RpcException("AXION_INVALID_INPUT", "Model name is too long.");
            provider["Model"] = trimmed;
            changed = true;
        }
        if (TryOptString(p, "baseUrl", out var baseUrl) && baseUrl is not null)
        {
            var trimmed = baseUrl.Trim();
            if (trimmed.Length > 1024) throw new RpcException("AXION_INVALID_INPUT", "Base URL is too long.");
            provider["BaseUrl"] = trimmed;
            changed = true;
        }
        if (!changed) throw new RpcException("AXION_INVALID_INPUT", $"No supported {section} setting was supplied.");

        var tempPath = configPath + ".axion.tmp";
        await File.WriteAllTextAsync(tempPath, root.ToJsonString(new JsonSerializerOptions { WriteIndented = true }) + Environment.NewLine, ct).ConfigureAwait(false);
        File.Move(tempPath, configPath, overwrite: true);
        return await LoadConfigAsync(path, createIfMissing: false, ct).ConfigureAwait(false);
    }

    private Task<object?> ValidateOpenAIAsync(JsonElement p, CancellationToken ct)
        => ValidateProviderKeyAsync(p, "OpenAI", "OPENAI_API_KEY", "https://api.openai.com/v1/chat/completions", anthropic: false, ct);

    private Task<object?> ValidateAnthropicAsync(JsonElement p, CancellationToken ct)
        => ValidateProviderKeyAsync(p, "Anthropic", "ANTHROPIC_API_KEY", "https://api.anthropic.com/v1/messages", anthropic: true, ct);

    private async Task<object?> ValidateProviderKeyAsync(JsonElement p, string providerName, string envKey, string defaultBaseUrl, bool anthropic, CancellationToken ct)
    {
        string apiKey = string.Empty;
        string baseUrl = string.Empty;
        if (TryOptString(p, "apiKey", out var keyOpt) && keyOpt is not null) apiKey = keyOpt.Trim();
        if (TryOptString(p, "baseUrl", out var urlOpt) && urlOpt is not null) baseUrl = urlOpt.Trim();

        if (string.IsNullOrWhiteSpace(apiKey))
        {
            try
            {
                var config = await LoadConfigAsync(RequireWorkspace(p), createIfMissing: false, ct).ConfigureAwait(false);
                var savedKey = anthropic ? config.Anthropic.ApiKey : config.OpenAI.ApiKey;
                var savedBase = anthropic ? config.Anthropic.BaseUrl : config.OpenAI.BaseUrl;
                if (string.IsNullOrWhiteSpace(apiKey)) apiKey = savedKey;
                if (string.IsNullOrWhiteSpace(baseUrl)) baseUrl = savedBase;
            }
            catch
            {
                // workspace not supplied; rely on env below
            }
        }
        if (string.IsNullOrWhiteSpace(apiKey)) apiKey = Environment.GetEnvironmentVariable(envKey) ?? string.Empty;
        if (string.IsNullOrWhiteSpace(apiKey))
            throw new RpcException("AXION_INVALID_INPUT", $"An {providerName} API key is required.");

        if (string.IsNullOrWhiteSpace(baseUrl)) baseUrl = defaultBaseUrl;
        var modelsUrl = baseUrl.Replace("/chat/completions", "/models", StringComparison.OrdinalIgnoreCase)
            .Replace("/messages", "/models", StringComparison.OrdinalIgnoreCase);
        if (!modelsUrl.Contains("/models", StringComparison.OrdinalIgnoreCase))
            modelsUrl = modelsUrl.TrimEnd('/') + "/models";

        using var http = new HttpClient();
        using var request = new HttpRequestMessage(HttpMethod.Get, modelsUrl);
        if (anthropic)
        {
            request.Headers.Add("x-api-key", apiKey);
            request.Headers.Add("anthropic-version", "2023-06-01");
        }
        else
        {
            request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", apiKey);
        }
        try
        {
            using var response = await http.SendAsync(request, ct).ConfigureAwait(false);
            if (response.IsSuccessStatusCode)
                return new { ok = true, message = $"{providerName} API key validated." };
            var body = await response.Content.ReadAsStringAsync(ct).ConfigureAwait(false);
            throw new RpcException("AXION_PROVIDER_INVALID_KEY", $"{providerName} rejected the key ({(int)response.StatusCode}): {body}");
        }
        catch (RpcException) { throw; }
        catch (Exception ex)
        {
            throw new RpcException("AXION_PROVIDER_VALIDATION_FAILED", $"Could not reach {providerName}: {ex.Message}");
        }
    }

    // ------------------------------------------------------------------ browser

    private static string ResolveProfileDir(BrowserOptions options)
    {
        if (!string.IsNullOrWhiteSpace(options.UserDataDir))
            return Environment.ExpandEnvironmentVariables(options.UserDataDir);
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "KeylessAgent", "chrome-profile");
    }

    private async Task<object?> BrowserStatusAsync(JsonElement p, CancellationToken ct)
    {
        var path = RequireWorkspace(p);
        var config = await LoadConfigAsync(path, createIfMissing: false, ct).ConfigureAwait(false);
        var profileDir = ResolveProfileDir(config.Browser);
        ChromeProfileState? state = null;
        string? error = null;
        try
        {
            state = await KeylessAgentServiceFactory.CreateChromeWindowController().GetStateAsync(config.Browser, ct).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            error = $"{ex.GetType().Name}: {ex.Message}";
        }

        return new
        {
            connected = state?.Active == true,
            verified = state is not null,
            debugPortOpen = state?.DebugPortOpen ?? false,
            ownedByAgent = state?.OwnedByAgent ?? false,
            processCount = state?.ProcessCount ?? 0,
            profileAvailable = Directory.Exists(profileDir),
            profileDir,
            debugPort = config.Browser.ChromeDebugPort,
            configuredChromePath = config.Browser.ChromePath,
            detectedChromePath = DetectChromePath(config.Browser.ChromePath),
            autoLaunchChrome = config.Browser.AutoLaunchChrome,
            reuseExistingTab = config.Browser.ReuseExistingTab,
            windowMode = config.Browser.WindowMode,
            maxTurnsPerChat = config.Browser.MaxTurnsPerChat,
            replySource = config.Browser.ReplySource.ToString(),
            deepSeekSession = "not_verified",
            deepSeekSessionNote = "AXION never reads browser cookies, tokens or storage. A DeepSeek login is confirmed only when the agent opens a chat.",
            lastCheckedAt = UtcNow(),
            error,
        };
    }

    private static string? DetectChromePath(string configured)
    {
        if (!string.IsNullOrWhiteSpace(configured))
        {
            var expanded = Environment.ExpandEnvironmentVariables(configured);
            return File.Exists(expanded) ? expanded : null;
        }

        var candidates = new List<string>();
        if (OperatingSystem.IsWindows())
        {
            var programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            var programFilesX86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (!string.IsNullOrEmpty(programFiles)) candidates.Add(Path.Combine(programFiles, "Google", "Chrome", "Application", "chrome.exe"));
            if (!string.IsNullOrEmpty(programFilesX86)) candidates.Add(Path.Combine(programFilesX86, "Google", "Chrome", "Application", "chrome.exe"));
            if (!string.IsNullOrEmpty(local)) candidates.Add(Path.Combine(local, "Google", "Chrome", "Application", "chrome.exe"));
        }
        else if (OperatingSystem.IsMacOS())
        {
            candidates.Add("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
            candidates.Add("/Applications/Chromium.app/Contents/MacOS/Chromium");
            candidates.Add("/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary");
        }
        else
        {
            candidates.Add("/usr/bin/google-chrome");
            candidates.Add("/usr/bin/google-chrome-stable");
            candidates.Add("/usr/bin/chromium");
            candidates.Add("/usr/bin/chromium-browser");
            candidates.Add("/snap/bin/chromium");
            candidates.Add("/opt/google/chrome/chrome");
        }

        if (!OperatingSystem.IsWindows())
        {
            var pathVariable = Environment.GetEnvironmentVariable("PATH");
            if (!string.IsNullOrWhiteSpace(pathVariable))
            {
                foreach (var directory in pathVariable.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
                {
                    foreach (var name in new[] { "google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome" })
                    {
                        try { candidates.Add(Path.Combine(directory.Trim(), name)); }
                        catch { /* malformed PATH entry */ }
                    }
                }
            }
        }

        return candidates.FirstOrDefault(File.Exists);
    }

    private async Task<object?> BrowserLaunchAsync(JsonElement p, CancellationToken ct)
    {
        var path = RequireWorkspace(p);
        var config = await LoadConfigAsync(path, createIfMissing: false, ct).ConfigureAwait(false);
        var ui = new HostUserInterface(this, "browser", ct);
        var outcome = await KeylessAgentServiceFactory.CreateBrowserConnector().ConnectAsync(config.Browser, ui, ct).ConfigureAwait(false);
        ct.ThrowIfCancellationRequested();
        if (!outcome.IsSuccess || outcome.Data.Attachment is null)
            throw new RpcException(outcome.Error?.Code ?? ErrorCodes.BrowserConnectionFailed, outcome.Error?.Message ?? "Could not launch or attach to Chrome.");

        var attachment = outcome.Data.Attachment;
        string? pageUrl = null;
        try { pageUrl = (outcome.Data.Page as Microsoft.Playwright.IPage)?.Url; } catch { /* informational only */ }

        ChromeProfileState? state = null;
        try { state = await KeylessAgentServiceFactory.CreateChromeWindowController().GetStateAsync(config.Browser, ct).ConfigureAwait(false); } catch { }

        return new
        {
            kind = attachment.Kind.ToString(),
            userDataDir = attachment.UserDataDir,
            launchedProcess = attachment.LaunchedProcess,
            launchedProcessId = attachment.LaunchedProcessId,
            pageUrl,
            connected = state?.Active ?? attachment.Kind != BrowserConnectionKind.PlaywrightLaunched,
            profileAvailable = Directory.Exists(ResolveProfileDir(config.Browser)),
            note = "Chrome was opened or attached by KeylessAgent Core. Log in to DeepSeek once in this dedicated profile; the login persists there.",
            checkedAt = UtcNow(),
        };
    }

    private async Task<object?> BrowserWindowAsync(JsonElement p, string action, CancellationToken ct)
    {
        var path = RequireWorkspace(p);
        var config = await LoadConfigAsync(path, createIfMissing: false, ct).ConfigureAwait(false);
        var controller = KeylessAgentServiceFactory.CreateChromeWindowController();
        Outcome outcome = action switch
        {
            "show" => await controller.ShowAsync(config.Browser, 0, ct).ConfigureAwait(false),
            "hide" => await controller.HideAsync(config.Browser, ct).ConfigureAwait(false),
            "close" => await controller.CloseAsync(config.Browser, allowAttached: false, ct).ConfigureAwait(false),
            _ => throw new RpcException("AXION_INVALID_INPUT", $"Unknown browser action: {action}"),
        };
        ct.ThrowIfCancellationRequested();
        if (!outcome.IsSuccess)
            throw new RpcException(outcome.Error?.Code ?? ErrorCodes.BrowserConnectionFailed, outcome.Error?.Message ?? $"Browser {action} failed.");
        return new
        {
            action,
            ok = true,
            message = action switch
            {
                "show" => "Chrome window is visible.",
                "hide" => "Chrome window moved to the tiny corner.",
                "close" => "The KeylessAgent Chrome profile process was closed.",
                _ => "Done.",
            },
        };
    }

    // ------------------------------------------------------------------ diagnostics

    private static int CountStatus(List<object> checks, string status)
    {
        var count = 0;
        foreach (var check in checks)
        {
            var prop = check.GetType().GetProperty("status");
            if (prop?.GetValue(check) as string == status) count++;
        }
        return count;
    }

    private async Task<object?> SystemDiagnosticsAsync(JsonElement p, CancellationToken ct)
    {
        var checks = new List<object>();
        void Add(string id, string label, string status, string detail) => checks.Add(new { id, label, status, detail });

        Add("os", "Operating system", "passed", RuntimeInformation.OSDescription);
        Add("dotnet", ".NET runtime", "passed", $".NET {Environment.Version} ({RuntimeInformation.ProcessArchitecture})");
        Add("engine", "KeylessAgent Core", "passed", $"Loaded {typeof(KeylessAgentServiceFactory).Assembly.GetName().Version?.ToString(3) ?? "unknown"}; turns run through IAgentLoop.");
        Add("ipc", "Desktop IPC", "passed", $"Runtime host protocol {Version} is responding on stdio.");

        var gitProbe = await RunProcessCaptureAsync("git", ["--version"], AppContext.BaseDirectory, ct).ConfigureAwait(false);
        Add("git", "Git", gitProbe.Ok ? "passed" : "failed", gitProbe.Ok ? gitProbe.Stdout.Trim() : gitProbe.Error);

        string? workspace = null;
        if (TryOptString(p, "path", out var rawPath) && !string.IsNullOrWhiteSpace(rawPath))
        {
            try { workspace = RequireWorkspace(p); }
            catch (RpcException ex) { Add("workspace", "Workspace permissions", "failed", ex.Message); }
        }

        IReadOnlyList<object> tools = [];
        if (workspace is not null)
        {
            try
            {
                var statuses = await KeylessAgentServiceFactory.CreateEnvironmentTools().GetToolsCachedAsync(workspace, true, ct).ConfigureAwait(false);
                tools = statuses.Values.OrderBy(t => ToolOrder(t.Tool)).Select(t => (object)new { tool = t.Tool, state = t.State, version = t.Version, command = t.Command }).ToList();
                var missing = statuses.Values.Where(t => t.State != ToolStates.Available).Select(t => t.Tool).ToList();
                Add("tools", "Required tools", missing.Count == 0 ? "passed" : "warning", missing.Count == 0 ? "git, dotnet, node, npm and python answered their version probes." : $"Missing or stub-only: {string.Join(", ", missing)}");
            }
            catch (Exception ex) { Add("tools", "Required tools", "warning", $"Tool probe failed: {ex.Message}"); }

            try
            {
                var agentDir = Path.Combine(workspace, ".agent");
                Directory.CreateDirectory(agentDir);
                var probe = Path.Combine(agentDir, $".axion-doctor-{Guid.NewGuid():N}");
                await File.WriteAllTextAsync(probe, "probe", ct).ConfigureAwait(false);
                File.Delete(probe);
                Add("workspace", "Workspace permissions", "passed", "The workspace is readable and writable. The write probe was removed.");
            }
            catch (Exception ex) { Add("workspace", "Workspace permissions", "failed", $"The workspace is not writable: {ex.Message}"); }

            try
            {
                var config = await LoadConfigAsync(workspace, createIfMissing: false, ct).ConfigureAwait(false);
                var state = await KeylessAgentServiceFactory.CreateChromeWindowController().GetStateAsync(config.Browser, ct).ConfigureAwait(false);
                var profileDir = ResolveProfileDir(config.Browser);
                var chromePath = DetectChromePath(config.Browser.ChromePath);
                Add("browser", "Chrome / dedicated profile", state.Active ? "passed" : "warning", state.Active ? $"Dedicated Chrome is running on port {config.Browser.ChromeDebugPort} ({state.ProcessCount} process(es))." : state.DebugPortOpen ? $"Port {config.Browser.ChromeDebugPort} is open but is not the KeylessAgent Chrome profile." : "The dedicated Chrome is not running. Launch it from the Browser page.");
                Add("chrome-binary", "Chrome executable", chromePath is not null ? "passed" : "warning", chromePath ?? "Chrome was not found in the configured path or the default install locations.");
                Add("profile", "Browser profile folder", Directory.Exists(profileDir) ? "passed" : "warning", Directory.Exists(profileDir) ? profileDir : $"Not created yet: {profileDir}. Launching Chrome once creates it.");
            }
            catch (Exception ex) { Add("browser", "Browser", "warning", $"{ex.GetType().Name}: {ex.Message}"); }
        }
        else if (!checks.Any(c => (string)c.GetType().GetProperty("id")!.GetValue(c)! == "workspace"))
        {
            Add("workspace", "Workspace permissions", "not_checked", "Select a workspace to check permissions and the browser profile.");
            Add("browser", "Chrome / dedicated profile", "not_checked", "Select a workspace to check the configured Chrome profile.");
            Add("tools", "Required tools", "not_checked", "Select a workspace to probe installed tools.");
        }

        try
        {
            var root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AXION");
            Directory.CreateDirectory(root);
            var probe = Path.Combine(root, $".probe-{Guid.NewGuid():N}");
            await File.WriteAllTextAsync(probe, "probe", ct).ConfigureAwait(false);
            File.Delete(probe);
            Add("storage", "Application storage", "passed", root);
        }
        catch (Exception ex) { Add("storage", "Application storage", "failed", ex.Message); }

        return new
        {
            checks,
            tools,
            passed = CountStatus(checks, "passed"),
            warnings = CountStatus(checks, "warning"),
            failed = CountStatus(checks, "failed"),
            checkedAt = UtcNow(),
            host = ProbeHost(),
        };
    }

    private async Task<object?> ChatDiagnosticsAsync(JsonElement p, CancellationToken ct)
    {
        var path = RequireWorkspace(p);
        var config = await LoadConfigAsync(path, createIfMissing: false, ct).ConfigureAwait(false);
        var outcome = await KeylessAgentServiceFactory.CreateChatDiagnostics().InspectAsync(path, config.Browser, captureDirectory: null, watch: false, ct).ConfigureAwait(false);
        ct.ThrowIfCancellationRequested();
        if (!outcome.IsSuccess || outcome.Data is null)
            throw new RpcException(outcome.Error?.Code ?? ErrorCodes.BrowserConnectionFailed, outcome.Error?.Message ?? "The live chat selector check failed.");
        return new { report = outcome.Data, checkedAt = UtcNow(), note = "Read-only selector check. It never sends a message or changes the chat." };
    }

    // ------------------------------------------------------------------ turns

    private async Task<object?> TurnRunAsync(JsonElement p, CancellationToken ct)
    {
        var sessionId = RequireString(p, "sessionId");
        if (sessionId.Length is 0 or > 128)
            throw new RpcException("AXION_INVALID_INPUT", "A valid session id is required.");
        var path = RequireWorkspace(p);
        var request = RequireString(p, "request");
        if (request.Length > MaxRequestChars)
            throw new RpcException("AXION_INVALID_INPUT", $"The request is too long ({request.Length} characters; limit {MaxRequestChars}).");
        var dryRun = OptBool(p, "dryRun") ?? false;
        var verbose = OptBool(p, "verbose") ?? false;
        var paceRaw = OptString(p, "pace") ?? nameof(AgentPace.Balanced);
        if (!Enum.TryParse<AgentPace>(paceRaw, ignoreCase: true, out var pace) || !Enum.IsDefined(pace))
            throw new RpcException("AXION_INVALID_INPUT", "Pace must be Step, Balanced or Batch.");
        var provider = (OptString(p, "provider") ?? "deepseek").Trim().ToLowerInvariant();
        if (provider is not ("deepseek" or "openai" or "anthropic"))
            throw new RpcException("AXION_INVALID_INPUT", "Provider must be deepseek, openai or anthropic.");

        if (!await _turnGate.WaitAsync(0, ct).ConfigureAwait(false))
            throw new RpcException("AXION_BUSY", "A turn is already running. Stop it before sending another request.");

        var turnCts = CancellationTokenSource.CreateLinkedTokenSource(ct, _shutdownCts.Token);
        lock (_stateLock)
        {
            _turnCts = turnCts;
            _turnSessionId = sessionId;
        }

        var startedAt = UtcNow();
        try
        {
            await EmitAsync("turn.started", new { sessionId, turnId = $"turn-{Guid.NewGuid():N}", workspace = path, request, dryRun, pace = pace.ToString(), provider, startedAt }, ct).ConfigureAwait(false);

            IAgentLoop loop;
            _currentProvider = provider;
            try { loop = GetLoop(path, verbose, provider); }
            catch (Exception ex)
            {
                var error = new { code = ErrorCodes.Internal, message = $"Could not initialize KeylessAgent Core: {ex.Message}" };
                await EmitAsync("turn.failed", new { sessionId, error, finishedAt = UtcNow() }, ct).ConfigureAwait(false);
                return new { status = "failed", result = (object?)null, error, startedAt, finishedAt = UtcNow() };
            }

            AgentTurnResult result;
            var ui = new HostUserInterface(this, sessionId, turnCts.Token, IsRemoteInvocation);
            try
            {
                result = await loop.RunAsync(path, request, ui, dryRun, turnCts.Token, refreshEnv: false, paceOverride: pace).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                var finishedAt = UtcNow();
                var error = new { code = ErrorCodes.Cancelled, message = "Stopped by user." };
                await EmitAsync("turn.stopped", new { sessionId, error, finishedAt }, CancellationToken.None).ConfigureAwait(false);
                return new { status = "stopped", result = (object?)null, error, startedAt, finishedAt };
            }

            if (result.ErrorMessage is not null)
            {
                var finishedAt = UtcNow();
                var error = new { code = result.ErrorCode ?? ErrorCodes.Internal, message = result.ErrorMessage };
                await EmitAsync("turn.failed", new { sessionId, result, error, finishedAt }, CancellationToken.None).ConfigureAwait(false);
                return new { status = "failed", result, error, startedAt, finishedAt };
            }

            if (result.StoppedReason is not null && result.ErrorCode == ErrorCodes.Cancelled)
            {
                var finishedAt = UtcNow();
                var error = new { code = ErrorCodes.Cancelled, message = result.StoppedReason };
                await EmitAsync("turn.stopped", new { sessionId, result, error, finishedAt }, CancellationToken.None).ConfigureAwait(false);
                return new { status = "stopped", result, error, startedAt, finishedAt };
            }

            var completedAt = UtcNow();
            await EmitAsync("turn.completed", new { sessionId, result, finishedAt = completedAt }, CancellationToken.None).ConfigureAwait(false);
            return new { status = "completed", result, error = (object?)null, startedAt, finishedAt = completedAt };
        }
        finally
        {
            lock (_stateLock)
            {
                if (ReferenceEquals(_turnCts, turnCts))
                {
                    _turnCts = null;
                    _turnSessionId = null;
                }
            }
            turnCts.Dispose();
            _turnGate.Release();
        }
    }

    private object CancelTurn(JsonElement p)
    {
        var sessionId = RequireString(p, "sessionId");
        return new { cancelled = CancelActiveTurn("Stopped by user.", sessionId), sessionId };
    }

    private bool CancelActiveTurn(string message, string? sessionId = null)
    {
        CancellationTokenSource? cts;
        lock (_stateLock)
        {
            if (_turnCts is null || (sessionId is not null && !string.Equals(_turnSessionId, sessionId, StringComparison.Ordinal)))
                return false;
            cts = _turnCts;
        }

        try { cts.Cancel(); } catch (ObjectDisposedException) { }

        foreach (var key in _pendingUi.Keys.ToArray())
        {
            if (_pendingUi.TryRemove(key, out var pending))
                pending.TrySetCanceled();
        }
        _ = EmitAsync("ui.cancelled", new { message }, CancellationToken.None);
        return true;
    }

    private IAgentLoop GetLoop(string workspace, bool verbose, string provider)
    {
        var key = workspace + "|" + (verbose ? "verbose" : "normal") + "|" + provider;
        lock (_loops)
        {
            if (!_loops.TryGetValue(key, out var loop))
            {
                loop = _loopFactory(workspace, verbose);
                _loops[key] = loop;
            }
            return loop;
        }
    }

    // ------------------------------------------------------------------ UI callbacks + events

    internal async Task EmitAsync(string type, object payload, CancellationToken ct = default)
    {
        try
        {
            var envelope = new Dictionary<string, object?>
            {
                ["method"] = "event",
                ["params"] = new Dictionary<string, object?> { ["type"] = type, ["payload"] = payload },
            };
            await WriteEnvelopeAsync(envelope, ct).ConfigureAwait(false);
        }
        catch (OperationCanceledException) { }
        catch (ObjectDisposedException) { }
        catch (IOException) { }

        try { EventEmitted?.Invoke(type, payload); }
        catch { /* observers must never break the agent loop */ }
    }

    internal async Task<JsonElement> RequestUiAsync(string method, object parameters, CancellationToken ct, JsonElement defaultValue)
    {
        var id = $"ui-{Interlocked.Increment(ref _nextUiId)}";
        var tcs = new TaskCompletionSource<JsonElement>(TaskCreationOptions.RunContinuationsAsynchronously);
        _pendingUi[id] = tcs;
        _pendingUiMethods[id] = method;
        try
        {
            var envelope = new Dictionary<string, object?> { ["id"] = id, ["method"] = method, ["params"] = parameters };
            await WriteEnvelopeAsync(envelope, ct).ConfigureAwait(false);
            try { UiRequested?.Invoke(id, method, parameters); }
            catch { /* observers must never break the agent loop */ }
            using var registration = ct.Register(() =>
            {
                if (_pendingUi.TryRemove(id, out var pending))
                {
                    _pendingUiMethods.TryRemove(id, out _);
                    pending.TrySetCanceled(ct);
                }
            });
            return await tcs.Task.ConfigureAwait(false);
        }
        catch (OperationCanceledException)
        {
            _pendingUi.TryRemove(id, out _);
            _pendingUiMethods.TryRemove(id, out _);
            await EmitAsync("ui.cancelled", new { id, method }, CancellationToken.None).ConfigureAwait(false);
            return defaultValue;
        }
        finally
        {
            _pendingUi.TryRemove(id, out _);
            _pendingUiMethods.TryRemove(id, out _);
        }
    }

    // ------------------------------------------------------------------ remote

    private async Task<object?> RemoteStatusAsync(JsonElement p, CancellationToken ct)
    {
        var remote = _remote;
        if (remote is null)
        {
            await _remoteGate.WaitAsync(ct).ConfigureAwait(false);
            try
            {
                remote = _remote;
                if (remote is null)
                {
                    remote = RemoteServer.CreateDefault(this);
                    await remote.StartAsync(ct).ConfigureAwait(false);
                    _remote = remote;
                }
            }
            finally
            {
                _remoteGate.Release();
            }
        }

        if (TryOptString(p, "path", out var path) && !string.IsNullOrWhiteSpace(path))
            remote.SetWorkspace(path);
        else if (TryOptString(p, "workspace", out var workspace) && !string.IsNullOrWhiteSpace(workspace))
            remote.SetWorkspace(workspace);
        return remote.GetStatus();
    }

    /// <summary>Dispatches a method for the authenticated remote server, restricted to <see cref="RemoteMethods"/>.</summary>
    internal async Task<JsonElement> InvokeRemoteAsync(string method, JsonElement parameters, CancellationToken ct)
    {
        if (!RemoteMethods.Contains(method))
            throw new RpcException("AXION_UNKNOWN_METHOD", $"Method is not available remotely: {method}");
        var previous = _remoteInvocation.Value;
        _remoteInvocation.Value = true;
        try
        {
            var result = await DispatchAsync(method, parameters, ct).ConfigureAwait(false);
            return result is null ? default : JsonSerializer.SerializeToElement(result, JsonOptions);
        }
        finally
        {
            _remoteInvocation.Value = previous;
        }
    }

    internal static bool IsRemoteInvocation => _remoteInvocation.Value;

    /// <summary>Completes a pending host-to-UI callback (confirm / ask / choice) with the UI's answer.</summary>
    internal bool RespondUi(string id, JsonElement result)
    {
        if (!_pendingUi.TryRemove(id, out var pending))
            return false;
        _pendingUiMethods.TryRemove(id, out var method);
        pending.TrySetResult(result);
        _ = EmitUiResolvedAsync(id, method);
        return true;
    }

    private async Task EmitUiResolvedAsync(string id, string? method)
    {
        try
        {
            await EmitAsync("ui.resolved", new { id, method = method ?? string.Empty }, CancellationToken.None).ConfigureAwait(false);
        }
        catch
        {
            // Notification is best-effort; the answer itself has already been delivered.
        }
    }

    // ------------------------------------------------------------------ transport

    private async Task WriteResultAsync(string id, object? result, CancellationToken ct)
    {
        await WriteEnvelopeAsync(new Dictionary<string, object?> { ["id"] = id, ["result"] = result }, ct).ConfigureAwait(false);
    }

    private async Task WriteErrorAsync(string? id, string code, string message, CancellationToken ct)
    {
        try
        {
            var envelope = new Dictionary<string, object?>
            {
                ["id"] = id,
                ["error"] = new Dictionary<string, object?> { ["code"] = code, ["message"] = message },
            };
            await WriteEnvelopeAsync(envelope, ct).ConfigureAwait(false);
        }
        catch (OperationCanceledException) { }
        catch (IOException) { }
    }

    private async Task WriteEnvelopeAsync(object envelope, CancellationToken ct)
    {
        var json = JsonSerializer.Serialize(envelope, JsonOptions);
        await _writeGate.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            await _output.WriteLineAsync(json.AsMemory(), ct).ConfigureAwait(false);
            await _output.FlushAsync(ct).ConfigureAwait(false);
        }
        finally
        {
            _writeGate.Release();
        }
    }

    // ------------------------------------------------------------------ small helpers

    private static string UtcNow() => DateTimeOffset.UtcNow.ToString("O");

    private static string RequireString(JsonElement p, string name)
    {
        if (p.ValueKind == JsonValueKind.Object && p.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String)
            return value.GetString() ?? string.Empty;
        throw new RpcException("AXION_INVALID_INPUT", $"Missing string parameter: {name}");
    }

    private static bool? OptBool(JsonElement p, string name)
    {
        if (p.ValueKind == JsonValueKind.Object && p.TryGetProperty(name, out var value) && value.ValueKind is JsonValueKind.True or JsonValueKind.False)
            return value.GetBoolean();
        return null;
    }

    private static string? OptString(JsonElement p, string name)
    {
        if (p.ValueKind == JsonValueKind.Object && p.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String)
            return value.GetString();
        return null;
    }

    private static bool TryOptString(JsonElement p, string name, out string? value)
    {
        value = null;
        if (p.ValueKind == JsonValueKind.Object && p.TryGetProperty(name, out var element) && element.ValueKind == JsonValueKind.String)
        {
            value = element.GetString();
            return true;
        }
        return false;
    }

    private static async Task<(bool Ok, string Stdout, string Stderr, string Error)> RunGitCaptureAsync(string workspace, IReadOnlyList<string> args, CancellationToken ct)
    {
        var full = new List<string> { "-c", "core.quotepath=false", "--no-pager" };
        full.AddRange(args);
        return await RunProcessCaptureAsync("git", full, workspace, ct).ConfigureAwait(false);
    }

    private static async Task<(bool Ok, string Stdout, string Stderr, string Error)> RunProcessCaptureAsync(string file, IReadOnlyList<string> args, string workingDirectory, CancellationToken ct)
    {
        try
        {
            var psi = new ProcessStartInfo
            {
                FileName = file,
                WorkingDirectory = workingDirectory,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8,
            };
            foreach (var arg in args) psi.ArgumentList.Add(arg);
            psi.Environment["GIT_TERMINAL_PROMPT"] = "0";
            psi.Environment["GIT_PAGER"] = "cat";

            using var process = new Process { StartInfo = psi };
            if (!process.Start()) return (false, string.Empty, string.Empty, $"Could not start {file}.");
            var stdoutTask = process.StandardOutput.ReadToEndAsync(ct);
            var stderrTask = process.StandardError.ReadToEndAsync(ct);
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromSeconds(30));
            try
            {
                await process.WaitForExitAsync(timeout.Token).ConfigureAwait(false);
            }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested)
            {
                try { process.Kill(entireProcessTree: true); } catch { }
                return (false, string.Empty, string.Empty, $"{file} timed out.");
            }
            var stdout = await stdoutTask.ConfigureAwait(false);
            var stderr = await stderrTask.ConfigureAwait(false);
            return process.ExitCode == 0
                ? (true, stdout, stderr, string.Empty)
                : (false, stdout, stderr, string.IsNullOrWhiteSpace(stderr) ? $"{file} exited with code {process.ExitCode}." : stderr.Trim());
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            return (false, string.Empty, string.Empty, $"{file} could not be started: {ex.Message}");
        }
    }

    /// <summary>Stops the host, cancels pending UI callbacks and releases resources.</summary>
    public async ValueTask DisposeAsync()
    {
        if (Interlocked.Exchange(ref _disposed, 1) != 0) return;
        CancelActiveTurn("Host is shutting down.");
        _shutdownCts.Cancel();
        var remote = _remote;
        _remote = null;
        if (remote is not null)
        {
            try { await remote.DisposeAsync().ConfigureAwait(false); }
            catch { /* best-effort */ }
        }
        foreach (var key in _pendingUi.Keys.ToArray())
        {
            if (_pendingUi.TryRemove(key, out var pending))
                pending.TrySetCanceled();
        }
        await Task.CompletedTask.ConfigureAwait(false);
        _remoteGate.Dispose();
        _writeGate.Dispose();
        _turnGate.Dispose();
        _shutdownCts.Dispose();
    }
}
