using System.Text.Json;
using ImanSoftware.KeylessAgent.Abstractions.Models;
using ImanSoftware.KeylessAgent.Abstractions.Models.Agent;
using ImanSoftware.KeylessAgent.Abstractions.Models.Enums;
using ImanSoftware.KeylessAgent.Abstractions.Models.Execution;
using ImanSoftware.KeylessAgent.Abstractions.Services;

namespace ImanSoftware.KeylessAgent.Host.Tests;

public sealed class ProtocolServerIntegrationTests
{
    private static string CreateWorkspace()
    {
        var path = Path.Combine(Path.GetTempPath(), "axion-host-tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(path);
        return path;
    }

    private static void DeleteWorkspace(string path)
    {
        try { Directory.Delete(path, recursive: true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }

    private static string GetErrorCode(JsonElement response)
        => response.GetProperty("error").GetProperty("code").GetString() ?? string.Empty;

    [Fact]
    public async Task HostReadyAndPing_ReportRealAgentLoopCapabilities()
    {
        await using var host = new ProtocolHarness();
        var ping = await host.RequestAsync("host.ping");
        var result = ping.GetProperty("result");

        Assert.Equal("AXION Runtime Host", result.GetProperty("name").GetString());
        Assert.Equal("1", result.GetProperty("protocolVersion").GetString());
        var capabilities = result.GetProperty("capabilities");
        Assert.True(capabilities.GetProperty("realAgentLoop").GetBoolean());
        Assert.False(capabilities.GetProperty("fakeChat").GetBoolean());
        Assert.True(capabilities.GetProperty("approvalCallbacks").GetBoolean());

        var ready = Assert.Single(host.Events("host.ready"));
        Assert.Equal("AXION Runtime Host", ProtocolHarness.EventPayload(ready).GetProperty("name").GetString());
    }

    [Fact]
    public async Task TurnRun_StreamsCoreEventsAndCompletes()
    {
        var workspace = CreateWorkspace();
        try
        {
            var loop = new ScriptedAgentLoop
            {
                Handler = turn =>
                {
                    turn.Ui.ShowProgress(new AgentProgressEvent(AgentEventType.SendingMessage, "Sending request"));
                    turn.Ui.Say("hello from the fake core");
                    turn.Ui.ShowDiff(new FileChange("notes.txt", FileChangeKind.Update, "old", "new"));
                    return Task.FromResult(new AgentTurnResult
                    {
                        Branch = "agent/test",
                        Turn = 1,
                        Summary = "All done",
                        CompletedByDone = true,
                    });
                },
            };

            await using var host = new ProtocolHarness((_, _) => loop);
            var response = await host.RequestAsync("turn.run", new
            {
                sessionId = "s-stream",
                path = workspace,
                request = "say hi",
                dryRun = true,
                pace = "Step",
                verbose = true,
            });

            Assert.False(response.TryGetProperty("error", out _));
            var envelope = response.GetProperty("result");
            Assert.Equal("completed", envelope.GetProperty("status").GetString());
            var result = envelope.GetProperty("result");
            Assert.Equal("All done", result.GetProperty("summary").GetString());
            Assert.Equal("agent/test", result.GetProperty("branch").GetString());

            var turn = Assert.Single(loop.Turns);
            Assert.Equal(workspace, turn.WorkspaceRoot);
            Assert.Equal("say hi", turn.Request);
            Assert.True(turn.DryRun);
            Assert.True(turn.RefreshEnv == false);
            Assert.Equal(AgentPace.Step, turn.PaceOverride);

            var started = Assert.Single(host.Events("turn.started"));
            Assert.Equal("s-stream", ProtocolHarness.EventPayload(started).GetProperty("sessionId").GetString());
            Assert.True(ProtocolHarness.EventPayload(started).GetProperty("dryRun").GetBoolean());

            var message = Assert.Single(host.Events("message.assistant"));
            Assert.Equal("hello from the fake core", ProtocolHarness.EventPayload(message).GetProperty("message").GetProperty("content").GetString());

            var progress = Assert.Single(host.Events("activity.progress"));
            Assert.Equal("SendingMessage", ProtocolHarness.EventPayload(progress).GetProperty("activity").GetProperty("type").GetString());

            var preview = Assert.Single(host.Events("file.preview"));
            Assert.Equal("notes.txt", ProtocolHarness.EventPayload(preview).GetProperty("change").GetProperty("path").GetString());

            Assert.Single(host.Events("turn.completed"));
        }
        finally
        {
            DeleteWorkspace(workspace);
        }
    }

    [Fact]
    public async Task TurnRun_ConfirmCallbackAcceptsDesktopApprovalObject()
    {
        var workspace = CreateWorkspace();
        try
        {
            bool? answer = null;
            var loop = new ScriptedAgentLoop
            {
                Handler = async turn =>
                {
                    answer = await turn.Ui.ConfirmAsync(new ConfirmRequest("Run command", "dotnet test"));
                    return new AgentTurnResult { Summary = answer.Value ? "approved" : "rejected" };
                },
            };

            await using var host = new ProtocolHarness((_, _) => loop);
            host.Send("turn.run", new { sessionId = "s-confirm", path = workspace, request = "run tests" }, "turn-confirm");

            var ui = await host.ReadAsync(root => root.TryGetProperty("method", out var method) && method.GetString() == "ui.confirm");
            var uiId = ui.GetProperty("id").GetString()!;
            var parameters = ui.GetProperty("params");
            Assert.StartsWith("ui-", uiId, StringComparison.Ordinal);
            Assert.Equal("s-confirm", parameters.GetProperty("sessionId").GetString());
            Assert.Equal("desktop", parameters.GetProperty("origin").GetString());
            Assert.Equal("Run command", parameters.GetProperty("title").GetString());
            Assert.Equal("command.run", parameters.GetProperty("operationType").GetString());

            // The desktop ApprovalModal answers { approved: true } through axion_respond_ui.
            host.RespondToUi(uiId, new { approved = true });

            // The response and the ui.resolved notification can arrive in either order.
            JsonElement response = default;
            JsonElement resolved = default;
            var gotResponse = false;
            var gotResolved = false;
            while (!gotResponse || !gotResolved)
            {
                var line = await host.ReadAsync(root =>
                    (root.TryGetProperty("id", out var id) && id.GetString() == "turn-confirm") ||
                    (ProtocolHarness.IsEvent(root) && ProtocolHarness.EventType(root) == "ui.resolved"));
                if (ProtocolHarness.IsEvent(line) && ProtocolHarness.EventType(line) == "ui.resolved")
                {
                    resolved = line;
                    gotResolved = true;
                }
                else
                {
                    response = line;
                    gotResponse = true;
                }
            }

            Assert.Equal("completed", response.GetProperty("result").GetProperty("status").GetString());
            Assert.Equal("approved", response.GetProperty("result").GetProperty("result").GetProperty("summary").GetString());
            Assert.True(answer);
            Assert.Equal(uiId, ProtocolHarness.EventPayload(resolved).GetProperty("id").GetString());
            Assert.Equal("ui.confirm", ProtocolHarness.EventPayload(resolved).GetProperty("method").GetString());
        }
        finally
        {
            DeleteWorkspace(workspace);
        }
    }

    [Theory]
    [InlineData("{\"approved\":true}", true)]
    [InlineData("{\"approved\":false}", false)]
    [InlineData("true", true)]
    [InlineData("false", false)]
    [InlineData("{}", false)]
    [InlineData("\"yes\"", false)]
    public async Task TurnRun_ConfirmCallbackApprovesOnlyExplicitTrue(string rawResult, bool expected)
    {
        var workspace = CreateWorkspace();
        try
        {
            bool? answer = null;
            var loop = new ScriptedAgentLoop
            {
                Handler = async turn =>
                {
                    answer = await turn.Ui.ConfirmAsync(new ConfirmRequest("Apply edit", "src/app.cs"));
                    return new AgentTurnResult { Summary = answer.Value ? "approved" : "rejected" };
                },
            };

            await using var host = new ProtocolHarness((_, _) => loop);
            host.Send("turn.run", new { sessionId = "s-confirm-raw", path = workspace, request = "edit" }, "turn-confirm-raw");
            var ui = await host.ReadAsync(root => root.TryGetProperty("method", out var method) && method.GetString() == "ui.confirm");
            var uiId = ui.GetProperty("id").GetString()!;
            var resultElement = JsonSerializer.Deserialize<JsonElement>(rawResult);
            host.SendRaw(JsonSerializer.Serialize(new Dictionary<string, object?> { ["id"] = uiId, ["result"] = resultElement }));

            var response = await host.ReadAsync(root => root.TryGetProperty("id", out var id) && id.GetString() == "turn-confirm-raw");
            Assert.Equal(expected, answer);
            Assert.Equal(expected ? "approved" : "rejected", response.GetProperty("result").GetProperty("result").GetProperty("summary").GetString());
        }
        finally
        {
            DeleteWorkspace(workspace);
        }
    }

    [Fact]
    public async Task TurnRun_AskAndChoiceCallbacksRoundTrip()
    {
        var workspace = CreateWorkspace();
        try
        {
            var loop = new ScriptedAgentLoop
            {
                Handler = async turn =>
                {
                    var answer = await turn.Ui.AskAsync("Which environment?");
                    var choice = await turn.Ui.ChooseAsync(new ChoiceRequest(
                        "Pick a branch action",
                        [new ChoiceOption("carry", "Carry changes"), new ChoiceOption("stash", "Stash changes")],
                        "carry"));
                    return new AgentTurnResult { Summary = $"{answer}|{choice.SelectedId}|{choice.Cancelled}" };
                },
            };

            await using var host = new ProtocolHarness((_, _) => loop);
            host.Send("turn.run", new { sessionId = "s-ask", path = workspace, request = "ask me" }, "turn-ask");

            var ask = await host.ReadAsync(root => root.TryGetProperty("method", out var method) && method.GetString() == "ui.ask");
            Assert.Equal("Which environment?", ask.GetProperty("params").GetProperty("question").GetString());
            host.RespondToUi(ask.GetProperty("id").GetString()!, "staging");

            var choice = await host.ReadAsync(root => root.TryGetProperty("method", out var method) && method.GetString() == "ui.choice");
            var choiceParams = choice.GetProperty("params");
            Assert.Equal("Pick a branch action", choiceParams.GetProperty("title").GetString());
            Assert.Equal("carry", choiceParams.GetProperty("defaultId").GetString());
            Assert.Equal(2, choiceParams.GetProperty("options").GetArrayLength());
            host.RespondToUi(choice.GetProperty("id").GetString()!, new { selectedId = "stash", cancelled = false });

            var response = await host.ReadAsync(root => root.TryGetProperty("id", out var id) && id.GetString() == "turn-ask");
            Assert.Equal("completed", response.GetProperty("result").GetProperty("status").GetString());
            Assert.Equal("staging|stash|False", response.GetProperty("result").GetProperty("result").GetProperty("summary").GetString());
        }
        finally
        {
            DeleteWorkspace(workspace);
        }
    }

    [Fact]
    public async Task TurnRun_MapsCoreFailureToFailedEnvelope()
    {
        var workspace = CreateWorkspace();
        try
        {
            var loop = new ScriptedAgentLoop
            {
                Handler = _ => Task.FromResult(new AgentTurnResult
                {
                    ErrorCode = ErrorCodes.Timeout,
                    ErrorMessage = "Model did not reply.",
                }),
            };

            await using var host = new ProtocolHarness((_, _) => loop);
            var response = await host.RequestAsync("turn.run", new { sessionId = "s-fail", path = workspace, request = "fail" });
            var envelope = response.GetProperty("result");

            Assert.Equal("failed", envelope.GetProperty("status").GetString());
            Assert.Equal(ErrorCodes.Timeout, envelope.GetProperty("error").GetProperty("code").GetString());
            Assert.Equal("Model did not reply.", envelope.GetProperty("error").GetProperty("message").GetString());

            var failed = Assert.Single(host.Events("turn.failed"));
            Assert.Equal(ErrorCodes.Timeout, ProtocolHarness.EventPayload(failed).GetProperty("error").GetProperty("code").GetString());
            Assert.Empty(host.Events("turn.completed"));
        }
        finally
        {
            DeleteWorkspace(workspace);
        }
    }

    [Fact]
    public async Task TurnCancel_StopsActiveTurnThroughCancellationToken()
    {
        var workspace = CreateWorkspace();
        try
        {
            var loop = new ScriptedAgentLoop
            {
                Handler = async turn =>
                {
                    await Task.Delay(Timeout.InfiniteTimeSpan, turn.CancellationToken);
                    return new AgentTurnResult();
                },
            };

            await using var host = new ProtocolHarness((_, _) => loop);
            host.Send("turn.run", new { sessionId = "s-cancel", path = workspace, request = "wait" }, "turn-cancel");
            await host.WaitForEventAsync("turn.started");

            var cancel = await host.RequestAsync("turn.cancel", new { sessionId = "s-cancel" });
            Assert.True(cancel.GetProperty("result").GetProperty("cancelled").GetBoolean());

            var response = await host.ReadAsync(root => root.TryGetProperty("id", out var id) && id.GetString() == "turn-cancel");
            var envelope = response.GetProperty("result");
            Assert.Equal("stopped", envelope.GetProperty("status").GetString());
            Assert.Equal(ErrorCodes.Cancelled, envelope.GetProperty("error").GetProperty("code").GetString());
            Assert.NotEmpty(host.Events("turn.stopped"));
            Assert.NotEmpty(host.Events("ui.cancelled"));
        }
        finally
        {
            DeleteWorkspace(workspace);
        }
    }

    [Fact]
    public async Task TurnRun_RejectsSecondTurnWhileBusy()
    {
        var workspace = CreateWorkspace();
        try
        {
            var gate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
            var loop = new ScriptedAgentLoop
            {
                Handler = async _ =>
                {
                    await gate.Task.WaitAsync(TimeSpan.FromSeconds(5));
                    return new AgentTurnResult { Summary = "first" };
                },
            };

            await using var host = new ProtocolHarness((_, _) => loop);
            host.Send("turn.run", new { sessionId = "s-busy-1", path = workspace, request = "first" }, "turn-busy-1");
            await host.WaitForEventAsync("turn.started");

            var second = await host.RequestAsync("turn.run", new { sessionId = "s-busy-2", path = workspace, request = "second" });
            Assert.Equal("AXION_BUSY", GetErrorCode(second));

            gate.SetResult();
            var first = await host.ReadAsync(root => root.TryGetProperty("id", out var id) && id.GetString() == "turn-busy-1");
            Assert.Equal("completed", first.GetProperty("result").GetProperty("status").GetString());
        }
        finally
        {
            DeleteWorkspace(workspace);
        }
    }

    [Fact]
    public async Task RequestValidation_RejectsBadTurnUndoAndBrowserInput()
    {
        var workspace = CreateWorkspace();
        try
        {
            await using var host = new ProtocolHarness((_, _) => new ScriptedAgentLoop());

            var badPace = await host.RequestAsync("turn.run", new { sessionId = "s-invalid", path = workspace, request = "x", pace = "Turbo" });
            Assert.Equal("AXION_INVALID_INPUT", GetErrorCode(badPace));

            var missingSession = await host.RequestAsync("turn.run", new { path = workspace, request = "x" });
            Assert.Equal("AXION_INVALID_INPUT", GetErrorCode(missingSession));

            var undo = await host.RequestAsync("changes.undo_latest", new { path = workspace });
            Assert.Equal("AXION_CONFIRMATION_REQUIRED", GetErrorCode(undo));

            var missingChrome = await host.RequestAsync("config.set_browser", new { path = workspace, chromePath = Path.Combine(workspace, "no-chrome.exe") });
            Assert.Equal("AXION_INVALID_INPUT", GetErrorCode(missingChrome));

            var unknown = await host.RequestAsync("shell.exec", new { path = workspace, command = "whoami" });
            Assert.Equal("AXION_UNKNOWN_METHOD", GetErrorCode(unknown));

            host.SendRaw("{\"method\":\"host.shutdown\",\"params\":{}}");
            var notification = await host.ReadAsync(root => root.TryGetProperty("error", out var error) && error.GetProperty("code").GetString() == "AXION_INVALID_INPUT");
            Assert.Equal(JsonValueKind.Null, notification.GetProperty("id").ValueKind);
            Assert.False(host.ServerTask.IsCompleted);
        }
        finally
        {
            DeleteWorkspace(workspace);
        }
    }

    [Fact]
    public async Task WorkspaceInspectAndConfig_SaveRealCoreSettingsAndRejectTraversal()
    {
        var workspace = CreateWorkspace();
        try
        {
            await using var host = new ProtocolHarness();
            var inspect = await host.RequestAsync("workspace.inspect", new { path = workspace });
            Assert.False(inspect.TryGetProperty("error", out _));
            var info = inspect.GetProperty("result");
            Assert.Equal(Path.GetFileName(workspace), info.GetProperty("name").GetString());
            Assert.True(info.GetProperty("capabilities").TryGetProperty("gitInstalled", out _));

            var invalid = await host.RequestAsync("config.set_approval_mode", new { path = workspace, mode = "Always" });
            Assert.Equal("AXION_INVALID_INPUT", GetErrorCode(invalid));

            var saved = await host.RequestAsync("config.set_approval_mode", new { path = workspace, mode = "Ask" });
            Assert.False(saved.TryGetProperty("error", out _));
            Assert.Equal("Ask", saved.GetProperty("result").GetProperty("mode").GetString());
            Assert.True(File.Exists(Path.Combine(workspace, "keyless.json")));

            var traversal = await host.RequestAsync("git.file", new { path = workspace, file = "../outside.txt" });
            Assert.Contains(GetErrorCode(traversal), new[] { "AXION_INVALID_PATH", "AXION_PATH_FORBIDDEN", "AXION_PATH_OUTSIDE" });
        }
        finally
        {
            DeleteWorkspace(workspace);
        }
    }

    [Fact]
    public async Task HostShutdown_AcknowledgesAndEndsReadLoop()
    {
        await using var host = new ProtocolHarness();
        var shutdown = await host.RequestAsync("host.shutdown");
        Assert.True(shutdown.GetProperty("result").GetProperty("ok").GetBoolean());
        await host.ServerTask.WaitAsync(TimeSpan.FromSeconds(5));
        Assert.True(host.ServerTask.IsCompletedSuccessfully);
    }

    [Fact]
    public async Task RealCoreFactory_IsWiredForTurnExecution()
    {
        // Without a loop factory the server uses the real KeylessAgent Core factory. This test
        // verifies the default probe reports that real loop and that invalid turn input never
        // reaches the browser or the network.
        var workspace = CreateWorkspace();
        try
        {
            await using var host = new ProtocolHarness();
            var ping = await host.RequestAsync("host.ping");
            var capabilities = ping.GetProperty("result").GetProperty("capabilities");
            Assert.True(capabilities.GetProperty("realAgentLoop").GetBoolean());
            Assert.False(capabilities.GetProperty("fakeChat").GetBoolean());
            Assert.False(capabilities.GetProperty("sessionHistoryFromEngine").GetBoolean());

            // Invalid pace is rejected before Core resolves or opens any browser.
            var rejected = await host.RequestAsync("turn.run", new { sessionId = "s-real", path = workspace, request = "test", pace = "Turbo" });
            Assert.Equal("AXION_INVALID_INPUT", GetErrorCode(rejected));
        }
        finally
        {
            DeleteWorkspace(workspace);
        }
    }

    [Fact]
    public async Task TurnRun_CommandResultObserver_EmitsCommandCompletedActivity()
    {
        var loop = new ScriptedAgentLoop
        {
            Handler = turn =>
            {
                var observer = Assert.IsAssignableFrom<ICommandResultObserver>(turn.Ui);
                observer.ShowCommandResult(new CommandExecutionResult
                {
                    Number = 2,
                    Kind = CommandKind.RunCommand,
                    Target = "node -e \"console.log('TERMINAL_OUTPUT')\"",
                    Status = CommandStatus.Ok,
                    Output = "TERMINAL_OUTPUT\n",
                    ExitCode = 0,
                    DurationSeconds = 0.4,
                });
                return Task.FromResult(new AgentTurnResult { Summary = "done" });
            },
        };
        await using var host = new ProtocolHarness((_, _) => loop);

        var response = await host.RequestAsync("turn.run", new { sessionId = "s-cmd", path = Path.GetTempPath(), request = "run", pace = "Step" });

        Assert.Equal("completed", response.GetProperty("result").GetProperty("status").GetString());
        var progress = host.Events("activity.progress");
        var completed = progress
            .Select(ProtocolHarness.EventPayload)
            .Last(p => p.GetProperty("activity").GetProperty("type").GetString() == "CommandCompleted");
        Assert.Equal("s-cmd", completed.GetProperty("sessionId").GetString());
        var activity = completed.GetProperty("activity");
        Assert.Equal("completed", activity.GetProperty("status").GetString());
        Assert.Equal("Command finished", activity.GetProperty("label").GetString());
        Assert.Equal("RunCommand", activity.GetProperty("commandKind").GetString());
        Assert.Equal("TERMINAL_OUTPUT\n", activity.GetProperty("output").GetString());
        Assert.Equal(0, activity.GetProperty("exitCode").GetInt32());
    }

    [Fact]
    public async Task TurnRun_AcceptsAndEchoesProvider()
    {
        var workspace = CreateWorkspace();
        try
        {
            var loop = new ScriptedAgentLoop
            {
                Handler = _ => Task.FromResult(new AgentTurnResult { Summary = "done", CompletedByDone = true }),
            };
            await using var host = new ProtocolHarness((_, _) => loop);
            var response = await host.RequestAsync("turn.run", new
            {
                sessionId = "s-provider",
                path = workspace,
                request = "hi",
                provider = "openai",
            });
            Assert.False(response.TryGetProperty("error", out _));
            var started = Assert.Single(host.Events("turn.started"));
            Assert.Equal("openai", ProtocolHarness.EventPayload(started).GetProperty("provider").GetString());
        }
        finally
        {
            DeleteWorkspace(workspace);
        }
    }

    [Fact]
    public async Task TurnRun_RejectsUnknownProvider()
    {
        var workspace = CreateWorkspace();
        try
        {
            var loop = new ScriptedAgentLoop
            {
                Handler = _ => Task.FromResult(new AgentTurnResult { Summary = "done", CompletedByDone = true }),
            };
            await using var host = new ProtocolHarness((_, _) => loop);
            var response = await host.RequestAsync("turn.run", new
            {
                sessionId = "s-badprovider",
                path = workspace,
                request = "hi",
                provider = "anthropic",
            });
            Assert.True(response.TryGetProperty("error", out var error));
            Assert.Equal("AXION_INVALID_INPUT", error.GetProperty("code").GetString());
        }
        finally
        {
            DeleteWorkspace(workspace);
        }
    }
}
