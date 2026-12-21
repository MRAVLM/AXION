using System.Text.Json;
using ImanSoftware.KeylessAgent.Abstractions.Models.Agent;
using ImanSoftware.KeylessAgent.Abstractions.Models.Enums;
using ImanSoftware.KeylessAgent.Abstractions.Models.Execution;
using ImanSoftware.KeylessAgent.Abstractions.Services;

namespace Axion.Host;

/// <summary>
/// Bridges Core's <see cref="IAgentUserInterface"/> to protocol events. Every notification sent
/// to the desktop describes something Core actually reported; nothing is simulated here.
/// </summary>
internal sealed class HostUserInterface : IAgentUserInterface, ICommandResultObserver
{
    private readonly ProtocolServer _server;
    private readonly string _sessionId;
    private readonly CancellationToken _turnToken;
    private readonly bool _isRemote;

    public HostUserInterface(ProtocolServer server, string sessionId, CancellationToken turnToken, bool remote = false)
    {
        _server = server;
        _sessionId = sessionId;
        _turnToken = turnToken;
        _isRemote = remote;
    }

    private string Origin => _isRemote ? "remote" : "desktop";

    public void Say(string message)
    {
        _ = _server.EmitAsync("message.assistant", new
        {
            sessionId = _sessionId,
            message = new
            {
                id = $"a-{Guid.NewGuid():N}",
                role = "assistant",
                content = message ?? string.Empty,
                createdAt = DateTimeOffset.UtcNow.ToString("O"),
            },
        });
    }

    public void ShowProgress(AgentProgressEvent progressEvent)
    {
        var type = progressEvent.Type.ToString();
        var running = progressEvent.Type is AgentEventType.SessionStarting
            or AgentEventType.ConnectingToBrowser
            or AgentEventType.OpeningChat
            or AgentEventType.UploadingAttachments
            or AgentEventType.SendingMessage
            or AgentEventType.WaitingForReply
            or AgentEventType.ValidatingReply
            or AgentEventType.RequestingResend
            or AgentEventType.ExecutingCommand
            or AgentEventType.AskingUser
            or AgentEventType.SendingResults
            or AgentEventType.RefreshingSnapshot;
        _ = _server.EmitAsync("activity.progress", new
        {
            sessionId = _sessionId,
            activity = new
            {
                id = $"p-{Guid.NewGuid():N}",
                type,
                label = LabelFor(progressEvent.Type),
                detail = progressEvent.Detail ?? string.Empty,
                status = progressEvent.Type == AgentEventType.TurnFinished ? "completed" : running ? "running" : "completed",
                createdAt = DateTimeOffset.UtcNow.ToString("O"),
            },
        });
    }

    public void ShowCommandResult(CommandExecutionResult result)
    {
        if (result.Kind == CommandKind.Say) return;

        var ok = result.Status == CommandStatus.Ok;
        var kind = result.Kind.ToString();
        var detail = result.Kind == CommandKind.RunCommand
            ? string.Join(" · ", new[]
                {
                    result.ExitCode is int exit ? $"exit {exit}" : result.Status.ToString(),
                    result.DurationSeconds is double seconds ? $"{seconds:0.0}s" : null,
                    result.ErrorMessage,
                }.Where(part => !string.IsNullOrWhiteSpace(part)))
            : result.ErrorMessage ?? result.Target;

        _ = _server.EmitAsync("activity.progress", new
        {
            sessionId = _sessionId,
            activity = new
            {
                id = $"c-{Guid.NewGuid():N}",
                type = "CommandCompleted",
                label = LabelForCommand(result),
                description = $"{result.Kind} {result.Target}".Trim(),
                detail = detail ?? string.Empty,
                status = ok ? "completed" : "failed",
                createdAt = DateTimeOffset.UtcNow.ToString("O"),
                commandKind = kind,
                target = result.Target,
                output = result.Output ?? string.Empty,
                exitCode = result.ExitCode,
                durationSeconds = result.DurationSeconds,
                errorMessage = result.ErrorMessage ?? string.Empty,
            },
        });
    }

    private static string LabelForCommand(CommandExecutionResult result)
    {
        var failed = result.Status != CommandStatus.Ok;
        return result.Kind switch
        {
            CommandKind.RunCommand => failed ? "Command failed" : "Command finished",
            CommandKind.NewFile => "File created",
            CommandKind.UpdateFile => "File updated",
            CommandKind.EditFile => "File edited",
            CommandKind.ReadFile => "File read",
            CommandKind.DeleteFile => "File deleted",
            CommandKind.MoveFile => "File moved",
            CommandKind.Mkdir => "Folder created",
            CommandKind.Commit => "Commit",
            CommandKind.Ask => "User answered",
            CommandKind.Done => "Done",
            _ => failed ? "Command failed" : "Command finished",
        };
    }

    public void ShowDiff(FileChange change)
    {
        _ = _server.EmitAsync("file.preview", new
        {
            sessionId = _sessionId,
            change = new
            {
                path = change.Path,
                kind = change.Kind.ToString().ToLowerInvariant(),
                oldContent = change.OldContent,
                newContent = change.NewContent,
            },
        });
    }

    public async Task<bool> ConfirmAsync(ConfirmRequest request)
    {
        var fallback = JsonSerializer.SerializeToElement(false);
        var result = await _server.RequestUiAsync("ui.confirm", new
        {
            sessionId = _sessionId,
            origin = Origin,
            title = request.Title,
            details = request.Details,
            operationType = Classify(request.Title, request.Details),
        }, _turnToken, fallback).ConfigureAwait(false);
        // Accept both the desktop shape { approved: true } and a raw boolean true.
        // Anything else (missing, false, malformed) is a safe rejection.
        if (result.ValueKind == JsonValueKind.True) return true;
        return result.ValueKind == JsonValueKind.Object
            && result.TryGetProperty("approved", out var approved)
            && approved.ValueKind == JsonValueKind.True;
    }

    public async Task<string> AskAsync(string question)
    {
        var fallback = JsonSerializer.SerializeToElement(string.Empty);
        var result = await _server.RequestUiAsync("ui.ask", new
        {
            sessionId = _sessionId,
            origin = Origin,
            question,
        }, _turnToken, fallback).ConfigureAwait(false);
        return result.ValueKind == JsonValueKind.String ? result.GetString() ?? string.Empty : string.Empty;
    }

    public async Task<ChoiceResult> ChooseAsync(ChoiceRequest request, CancellationToken cancellationToken = default)
    {
        var fallback = JsonSerializer.SerializeToElement(new { selectedId = (string?)null, cancelled = true });
        using var linked = CancellationTokenSource.CreateLinkedTokenSource(_turnToken, cancellationToken);
        var result = await _server.RequestUiAsync("ui.choice", new
        {
            sessionId = _sessionId,
            origin = Origin,
            title = request.Title,
            defaultId = request.DefaultId,
            options = request.Options.Select(o => new { id = o.Id, label = o.Label, description = o.Description }).ToList(),
        }, linked.Token, fallback).ConfigureAwait(false);

        if (result.ValueKind != JsonValueKind.Object)
            return ChoiceResult.CancelledMenu();
        var cancelled = result.TryGetProperty("cancelled", out var c) && c.ValueKind == JsonValueKind.True;
        var selected = result.TryGetProperty("selectedId", out var s) && s.ValueKind == JsonValueKind.String ? s.GetString() : null;
        return cancelled || selected is null ? ChoiceResult.CancelledMenu() : new ChoiceResult(selected, false);
    }

    public IDisposable BeginWait(string message)
    {
        _ = _server.EmitAsync("wait", new { sessionId = _sessionId, waiting = true, message = message ?? string.Empty });
        return new WaitScope(_server, _sessionId);
    }

    private static string LabelFor(AgentEventType type) => type switch
    {
        AgentEventType.SessionStarting => "Preparing session",
        AgentEventType.ConnectingToBrowser => "Connecting to browser",
        AgentEventType.OpeningChat => "Opening chat",
        AgentEventType.UploadingAttachments => "Uploading workspace context",
        AgentEventType.SendingMessage => "Sending request",
        AgentEventType.WaitingForReply => "Waiting for model reply",
        AgentEventType.ValidatingReply => "Validating AgentScript reply",
        AgentEventType.RequestingResend => "Requesting a corrected reply",
        AgentEventType.ExecutingCommand => "Executing command",
        AgentEventType.AskingUser => "Waiting for your answer",
        AgentEventType.SendingResults => "Sending results to model",
        AgentEventType.RefreshingSnapshot => "Refreshing workspace snapshot",
        AgentEventType.TurnFinished => "Turn finished",
        _ => type.ToString(),
    };

    private static string Classify(string title, string details)
    {
        var text = (title + " " + details).ToLowerInvariant();
        if (text.Contains("run ") || text.Contains("runcommand") || text.Contains("command") || text.Contains("execute")) return "command.run";
        if (text.Contains("delete") || text.Contains("remove file")) return "file.delete";
        if (text.Contains("move") || text.Contains("rename")) return "file.move";
        if (text.Contains("write") || text.Contains("edit") || text.Contains("change") || text.Contains("create") || text.Contains("overwrite")) return "file.edit";
        return "confirmation";
    }

    private sealed class WaitScope : IDisposable
    {
        private readonly ProtocolServer _server;
        private readonly string _sessionId;
        private int _disposed;

        public WaitScope(ProtocolServer server, string sessionId)
        {
            _server = server;
            _sessionId = sessionId;
        }

        public void Dispose()
        {
            if (Interlocked.Exchange(ref _disposed, 1) == 0)
                _ = _server.EmitAsync("wait", new { sessionId = _sessionId, waiting = false, message = string.Empty });
        }
    }
}
