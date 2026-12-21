using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Axion.Host;
using ImanSoftware.KeylessAgent.Abstractions.Models.Agent;
using ImanSoftware.KeylessAgent.Abstractions.Models.Enums;

namespace ImanSoftware.KeylessAgent.Host.Tests;

public sealed class RemoteServerTests : IDisposable
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), "axion-remote-tests", Guid.NewGuid().ToString("N"));
    private readonly string _workspace;
    private readonly string _webRoot;

    public RemoteServerTests()
    {
        _workspace = Path.Combine(_root, "ws");
        _webRoot = Path.Combine(_root, "web");
        Directory.CreateDirectory(_workspace);
        Directory.CreateDirectory(_webRoot);
        File.WriteAllText(Path.Combine(_webRoot, "index.html"), "<!doctype html><title>AXION Remote Test</title>");
        File.WriteAllText(Path.Combine(_webRoot, "app.js"), "console.log('remote');");
    }

    public void Dispose()
    {
        try { Directory.Delete(_root, recursive: true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }

    private static HttpClient Client(RemoteServer server) => new()
    {
        BaseAddress = new Uri($"http://127.0.0.1:{server.Port}/"),
        Timeout = TimeSpan.FromSeconds(10),
    };

    [Fact]
    public async Task Token_IsStable_AndPersisted()
    {
        var stateDir = Path.Combine(_root, "state");
        var first = RemoteServer.LoadOrCreateToken(stateDir);
        var second = RemoteServer.LoadOrCreateToken(stateDir);

        Assert.True(first.Length >= 32);
        Assert.Equal(first, second);
        Assert.Equal(first, File.ReadAllText(Path.Combine(stateDir, "remote-token.txt")).Trim());
    }

    [Fact]
    public async Task Health_IsPublic_ButApiRequiresToken_AndStaticIsServed()
    {
        await using var harness = new ProtocolHarness();
        await using var remote = new RemoteServer(harness.Server, "secret-token", 0, _webRoot, IPAddress.Loopback);
        await remote.StartAsync();
        using var client = Client(remote);

        var health = await client.GetAsync("/api/health");
        Assert.Equal(HttpStatusCode.OK, health.StatusCode);

        var unauthorized = await client.GetAsync("/api/status");
        Assert.Equal(HttpStatusCode.Unauthorized, unauthorized.StatusCode);

        var wrong = await client.GetAsync("/api/status?token=nope");
        Assert.Equal(HttpStatusCode.Unauthorized, wrong.StatusCode);

        var status = await client.GetAsync("/api/status?token=secret-token");
        Assert.Equal(HttpStatusCode.OK, status.StatusCode);
        using var statusDoc = JsonDocument.Parse(await status.Content.ReadAsStringAsync());
        Assert.True(statusDoc.RootElement.GetProperty("ok").GetBoolean());
        Assert.Equal(string.Empty, statusDoc.RootElement.GetProperty("workspace").GetString());
        Assert.Equal("secret-token", statusDoc.RootElement.GetProperty("remote").GetProperty("token").GetString());

        var bearer = new HttpRequestMessage(HttpMethod.Get, "/api/status");
        bearer.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", "secret-token");
        var bearerResponse = await client.SendAsync(bearer);
        Assert.Equal(HttpStatusCode.OK, bearerResponse.StatusCode);

        var index = await client.GetStringAsync("/");
        Assert.Contains("AXION Remote Test", index);
        var script = await client.GetStringAsync("/app.js");
        Assert.Contains("console.log", script);
        var missing = await client.GetAsync("/..%2fsecret.txt");
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
    }

    [Fact]
    public async Task Call_InjectsWorkspace_RejectsDisallowedMethods_AndStreamsEvents()
    {
        var loop = new ScriptedAgentLoop
        {
            Handler = turn =>
            {
                turn.Ui.ShowProgress(new AgentProgressEvent(AgentEventType.SendingMessage, "Sending request"));
                turn.Ui.Say("hello from remote");
                return Task.FromResult(new AgentTurnResult { Turn = 1, Summary = "Done remotely", CompletedByDone = true });
            },
        };
        await using var harness = new ProtocolHarness((_, _) => loop);
        await using var remote = new RemoteServer(harness.Server, "secret-token", 0, _webRoot, IPAddress.Loopback);
        await remote.StartAsync();
        remote.SetWorkspace(_workspace);
        using var client = Client(remote);

        // Disallowed methods never reach the host.
        var shutdown = await client.PostAsJsonAsync("/api/call?token=secret-token", new { method = "host.shutdown", @params = new { } });
        Assert.Equal(HttpStatusCode.OK, shutdown.StatusCode);
        using (var shutdownDoc = JsonDocument.Parse(await shutdown.Content.ReadAsStringAsync()))
        {
            Assert.False(shutdownDoc.RootElement.GetProperty("ok").GetBoolean());
            Assert.Equal("AXION_UNKNOWN_METHOD", shutdownDoc.RootElement.GetProperty("error").GetProperty("code").GetString());
        }

        // Open the SSE stream before starting the turn.
        using var sseRequest = new HttpRequestMessage(HttpMethod.Get, "/api/events?token=secret-token");
        using var sseResponse = await client.SendAsync(sseRequest, HttpCompletionOption.ResponseHeadersRead);
        Assert.Equal(HttpStatusCode.OK, sseResponse.StatusCode);
        Assert.Equal("text/event-stream", sseResponse.Content.Headers.ContentType?.MediaType);
        await using var sseStream = await sseResponse.Content.ReadAsStreamAsync();
        using var reader = new StreamReader(sseStream, Encoding.UTF8);

        var turnResponse = await client.PostAsJsonAsync("/api/call?token=secret-token", new
        {
            method = "turn.run",
            @params = new { sessionId = "s-remote", request = "say hi", pace = "Step", path = Path.GetTempPath() },
        });
        Assert.Equal(HttpStatusCode.OK, turnResponse.StatusCode);
        using var turnDoc = JsonDocument.Parse(await turnResponse.Content.ReadAsStringAsync());
        Assert.True(turnDoc.RootElement.GetProperty("ok").GetBoolean());
        var envelope = turnDoc.RootElement.GetProperty("result");
        Assert.Equal("completed", envelope.GetProperty("status").GetString());

        // turn.run injects the active workspace because the PWA never sends a path.
        var turn = Assert.Single(loop.Turns);
        Assert.Equal(_workspace, turn.WorkspaceRoot);
        Assert.Equal("say hi", turn.Request);

        var events = new List<string>();
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        while (!events.Any(e => e.Contains("\"type\":\"turn.completed\"")))
        {
            var line = await reader.ReadLineAsync(timeout.Token);
            Assert.NotNull(line);
            if (line!.StartsWith("data: ", StringComparison.Ordinal)) events.Add(line[6..]);
        }
        Assert.Contains(events, e => e.Contains("message.assistant") && e.Contains("hello from remote"));
        Assert.Contains(events, e => e.Contains("activity.progress"));
        Assert.Contains(events, e => e.Contains("turn.started"));
    }

    [Fact]
    public async Task UiRequest_IsStreamed_AndAnswerIsDeliveredBackToTheHost()
    {
        bool? approved = null;
        var uiSeen = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var loop = new ScriptedAgentLoop
        {
            Handler = async turn =>
            {
                uiSeen.TrySetResult();
                approved = await turn.Ui.ConfirmAsync(new ConfirmRequest("Run command", "dotnet test"));
                return new AgentTurnResult { Turn = 1, Summary = "answered", CompletedByDone = true };
            },
        };
        await using var harness = new ProtocolHarness((_, _) => loop);
        await using var remote = new RemoteServer(harness.Server, "secret-token", 0, _webRoot, IPAddress.Loopback);
        await remote.StartAsync();
        remote.SetWorkspace(_workspace);
        using var client = Client(remote);

        using var sseRequest = new HttpRequestMessage(HttpMethod.Get, "/api/events?token=secret-token");
        using var sseResponse = await client.SendAsync(sseRequest, HttpCompletionOption.ResponseHeadersRead);
        await using var sseStream = await sseResponse.Content.ReadAsStreamAsync();
        using var reader = new StreamReader(sseStream, Encoding.UTF8);

        var turnTask = client.PostAsJsonAsync("/api/call?token=secret-token", new
        {
            method = "turn.run",
            @params = new { sessionId = "s-ui", request = "run tests", pace = "Step" },
        });

        string? uiPayload = null;
        using (var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5)))
        {
            while (uiPayload is null)
            {
                var line = await reader.ReadLineAsync(timeout.Token);
                Assert.NotNull(line);
                if (line!.StartsWith("data: ", StringComparison.Ordinal) && line.Contains("\"type\":\"ui.request\""))
                    uiPayload = line[6..];
            }
        }

        using var uiDoc = JsonDocument.Parse(uiPayload!);
        var payload = uiDoc.RootElement.GetProperty("payload");
        var id = payload.GetProperty("id").GetString();
        Assert.NotNull(id);
        Assert.Equal("ui.confirm", payload.GetProperty("method").GetString());
        Assert.Equal("remote", payload.GetProperty("parameters").GetProperty("origin").GetString());

        var answer = await client.PostAsJsonAsync("/api/ui?token=secret-token", new { id, result = new { approved = true } });
        Assert.Equal(HttpStatusCode.OK, answer.StatusCode);
        using var answerDoc = JsonDocument.Parse(await answer.Content.ReadAsStringAsync());
        Assert.True(answerDoc.RootElement.GetProperty("handled").GetBoolean());

        string? resolvedPayload = null;
        using (var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5)))
        {
            while (resolvedPayload is null)
            {
                var line = await reader.ReadLineAsync(timeout.Token);
                Assert.NotNull(line);
                if (line!.StartsWith("data: ", StringComparison.Ordinal) && line.Contains("\"type\":\"ui.resolved\""))
                    resolvedPayload = line[6..];
            }
        }
        using var resolvedDoc = JsonDocument.Parse(resolvedPayload!);
        var resolved = resolvedDoc.RootElement.GetProperty("payload");
        Assert.Equal(id, resolved.GetProperty("id").GetString());
        Assert.Equal("ui.confirm", resolved.GetProperty("method").GetString());

        var turnResponse = await turnTask.WaitAsync(TimeSpan.FromSeconds(5));
        using var turnDoc = JsonDocument.Parse(await turnResponse.Content.ReadAsStringAsync());
        Assert.True(turnDoc.RootElement.GetProperty("ok").GetBoolean());
        Assert.True(approved);
    }

    [Fact]
    public async Task DesktopUiAnswer_ResolvesRemotePrompt_AndRejectsLatePhoneAnswer()
    {
        bool? approved = null;
        var loop = new ScriptedAgentLoop
        {
            Handler = async turn =>
            {
                approved = await turn.Ui.ConfirmAsync(new ConfirmRequest("Write file", "notes.txt"));
                return new AgentTurnResult { Summary = approved.Value ? "desktop approved" : "rejected" };
            },
        };
        await using var harness = new ProtocolHarness((_, _) => loop);
        await using var remote = new RemoteServer(harness.Server, "secret-token", 0, _webRoot, IPAddress.Loopback);
        await remote.StartAsync();
        remote.SetWorkspace(_workspace);
        using var client = Client(remote);

        using var sseRequest = new HttpRequestMessage(HttpMethod.Get, "/api/events?token=secret-token");
        using var sseResponse = await client.SendAsync(sseRequest, HttpCompletionOption.ResponseHeadersRead);
        await using var sseStream = await sseResponse.Content.ReadAsStreamAsync();
        using var reader = new StreamReader(sseStream, Encoding.UTF8);

        var turnTask = client.PostAsJsonAsync("/api/call?token=secret-token", new
        {
            method = "turn.run",
            @params = new { sessionId = "s-desktop-answer", request = "write notes", pace = "Step" },
        });

        var desktopUi = await harness.ReadAsync(root =>
            root.TryGetProperty("method", out var method) && method.GetString() == "ui.confirm");
        var id = desktopUi.GetProperty("id").GetString()!;
        // The request was initiated from the phone, so it is marked remote even when the desktop answers it.
        Assert.Equal("remote", desktopUi.GetProperty("params").GetProperty("origin").GetString());

        // The desktop ApprovalModal answers through axion_respond_ui instead of the phone.
        harness.RespondToUi(id, new { approved = true });

        var events = new List<string>();
        using (var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5)))
        {
            while (!events.Any(e => e.Contains("\"type\":\"ui.resolved\"")))
            {
                var line = await reader.ReadLineAsync(timeout.Token);
                Assert.NotNull(line);
                if (line!.StartsWith("data: ", StringComparison.Ordinal)) events.Add(line[6..]);
            }
        }

        Assert.Contains(events, e => e.Contains("\"type\":\"ui.request\"") && e.Contains(id));
        var resolvedLine = Assert.Single(events, e => e.Contains("\"type\":\"ui.resolved\""));
        using var resolvedDoc = JsonDocument.Parse(resolvedLine);
        var resolved = resolvedDoc.RootElement.GetProperty("payload");
        Assert.Equal(id, resolved.GetProperty("id").GetString());
        Assert.Equal("ui.confirm", resolved.GetProperty("method").GetString());

        // The phone's later answer is ignored because the first answer already won.
        var late = await client.PostAsJsonAsync("/api/ui?token=secret-token", new { id, result = new { approved = false } });
        Assert.Equal(HttpStatusCode.OK, late.StatusCode);
        using var lateDoc = JsonDocument.Parse(await late.Content.ReadAsStringAsync());
        Assert.False(lateDoc.RootElement.GetProperty("handled").GetBoolean());

        var turnResponse = await turnTask.WaitAsync(TimeSpan.FromSeconds(5));
        using var turnDoc = JsonDocument.Parse(await turnResponse.Content.ReadAsStringAsync());
        Assert.True(turnDoc.RootElement.GetProperty("ok").GetBoolean());
        Assert.Equal("desktop approved", turnDoc.RootElement.GetProperty("result").GetProperty("result").GetProperty("summary").GetString());
        Assert.True(approved);
    }
}
