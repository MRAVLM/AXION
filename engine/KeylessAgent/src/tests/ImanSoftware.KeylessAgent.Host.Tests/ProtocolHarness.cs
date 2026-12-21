using System.Text;
using System.Text.Json;
using System.Threading.Channels;
using Axion.Host;
using ImanSoftware.KeylessAgent.Abstractions.Models.Agent;
using ImanSoftware.KeylessAgent.Abstractions.Models.Enums;
using ImanSoftware.KeylessAgent.Abstractions.Services;

namespace ImanSoftware.KeylessAgent.Host.Tests;

/// <summary>
/// Runs the real <see cref="ProtocolServer"/> in-process over channel-backed stdio streams,
/// so tests speak the exact NDJSON protocol without spawning a process.
/// </summary>
internal sealed class ProtocolHarness : IAsyncDisposable
{
    private readonly ChannelTextReader _reader = new();
    private readonly ChannelTextWriter _writer = new();
    private readonly ProtocolServer _server;
    private readonly CancellationTokenSource _cts = new();
    private readonly List<JsonElement> _seen = [];
    private int _nextId;

    public ProtocolHarness(Func<string, bool, IAgentLoop>? loopFactory = null, int timeoutMs = 15000)
    {
        TimeoutMs = timeoutMs;
        _server = new ProtocolServer(_reader, _writer, loopFactory);
        ServerTask = Task.Run(() => _server.RunAsync(_cts.Token));
    }

    public int TimeoutMs { get; set; }

    public Task ServerTask { get; }

    public ProtocolServer Server => _server;

    public IReadOnlyList<JsonElement> Seen => _seen;

    public static bool IsEvent(JsonElement root)
        => root.TryGetProperty("method", out var method) && method.ValueKind == JsonValueKind.String && method.GetString() == "event";

    public static string EventType(JsonElement root)
        => root.GetProperty("params").GetProperty("type").GetString() ?? string.Empty;

    public static JsonElement EventPayload(JsonElement root)
        => root.GetProperty("params").GetProperty("payload");

    public JsonElement[] Events(string type)
        => _seen.Where(root => IsEvent(root) && EventType(root) == type).ToArray();

    public void Send(string method, object? parameters = null, string? id = null)
    {
        var envelope = new Dictionary<string, object?>
        {
            ["id"] = id ?? $"req-{Interlocked.Increment(ref _nextId)}",
            ["method"] = method,
            ["params"] = parameters ?? new { },
        };
        _reader.Push(JsonSerializer.Serialize(envelope));
    }

    public void SendRaw(string line) => _reader.Push(line);

    public void RespondToUi(string id, object result)
        => _reader.Push(JsonSerializer.Serialize(new Dictionary<string, object?> { ["id"] = id, ["result"] = result }));

    public async Task<JsonElement> RequestAsync(string method, object? parameters = null)
    {
        var id = $"req-{Interlocked.Increment(ref _nextId)}";
        Send(method, parameters, id);
        return await ReadAsync(root => root.TryGetProperty("id", out var value) && value.ValueKind == JsonValueKind.String && value.GetString() == id).ConfigureAwait(false);
    }

    public async Task<JsonElement> ReadAsync(Func<JsonElement, bool> predicate)
    {
        using var timeout = new CancellationTokenSource(TimeoutMs);
        while (true)
        {
            string line;
            try
            {
                line = await _writer.Lines.Reader.ReadAsync(timeout.Token).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                throw new TimeoutException($"Timed out after {TimeoutMs} ms waiting for host output.");
            }

            using var document = JsonDocument.Parse(line);
            var root = document.RootElement.Clone();
            _seen.Add(root);
            if (predicate(root)) return root;
        }
    }

    public Task<JsonElement> WaitForEventAsync(string type)
        => ReadAsync(root => IsEvent(root) && EventType(root) == type);

    public async ValueTask DisposeAsync()
    {
        _reader.Complete();
        _cts.Cancel();
        try
        {
            await ServerTask.WaitAsync(TimeSpan.FromSeconds(5)).ConfigureAwait(false);
        }
        catch (TimeoutException)
        {
            // The test is already over; disposal must not mask the real failure.
        }
        catch (OperationCanceledException)
        {
        }

        await _server.DisposeAsync().ConfigureAwait(false);
        _writer.Lines.Writer.TryComplete();
        _cts.Dispose();
    }

    private sealed class ChannelTextReader : TextReader
    {
        private readonly Channel<string> _lines = Channel.CreateUnbounded<string>();

        public void Push(string line) => _lines.Writer.TryWrite(line);

        public void Complete() => _lines.Writer.TryComplete();

        public override Task<string?> ReadLineAsync() => ReadLineCoreAsync();

        private async Task<string?> ReadLineCoreAsync()
        {
            try
            {
                return await _lines.Reader.ReadAsync().ConfigureAwait(false);
            }
            catch (ChannelClosedException)
            {
                return null;
            }
        }
    }

    private sealed class ChannelTextWriter : TextWriter
    {
        public Channel<string> Lines { get; } = Channel.CreateUnbounded<string>();

        public override Encoding Encoding => Encoding.UTF8;

        public override Task WriteLineAsync(ReadOnlyMemory<char> buffer, CancellationToken cancellationToken = default)
        {
            Lines.Writer.TryWrite(buffer.ToString());
            return Task.CompletedTask;
        }

        public override void WriteLine(string? value)
        {
            if (value is not null) Lines.Writer.TryWrite(value);
        }

        public override void Flush()
        {
        }

        public override Task FlushAsync(CancellationToken cancellationToken = default) => Task.CompletedTask;
    }
}

/// <summary>An <see cref="IAgentLoop"/> test double that runs a caller-supplied script.</summary>
internal sealed class ScriptedAgentLoop : IAgentLoop
{
    public Func<ScriptedTurn, Task<AgentTurnResult>> Handler { get; set; }
        = _ => Task.FromResult(new AgentTurnResult());

    public List<ScriptedTurn> Turns { get; } = [];

    public Task<AgentTurnResult> RunAsync(
        string workspaceRoot,
        string request,
        IAgentUserInterface ui,
        bool dryRun = false,
        CancellationToken cancellationToken = default,
        bool refreshEnv = false,
        AgentPace? paceOverride = null)
    {
        var turn = new ScriptedTurn(workspaceRoot, request, ui, dryRun, cancellationToken, refreshEnv, paceOverride);
        lock (Turns)
        {
            Turns.Add(turn);
        }

        return Handler(turn);
    }

    public sealed record ScriptedTurn(
        string WorkspaceRoot,
        string Request,
        IAgentUserInterface Ui,
        bool DryRun,
        CancellationToken CancellationToken,
        bool RefreshEnv,
        AgentPace? PaceOverride);
}
