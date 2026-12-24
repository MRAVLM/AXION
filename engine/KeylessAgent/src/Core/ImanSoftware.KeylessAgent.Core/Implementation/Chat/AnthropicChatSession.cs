using System.Net.Http;
using System.Text;
using System.Text.Json;
using ImanSoftware.KeylessAgent.Abstractions.Models.Chat;
using ImanSoftware.KeylessAgent.Abstractions.Models.Snapshot;
using ImanSoftware.KeylessAgent.Abstractions.Services;
using ImanSoftware.Outcomes;
using Microsoft.Extensions.Logging;

namespace ImanSoftware.KeylessAgent.Core.Implementation.Chat;

/// <summary>
/// One Anthropic Messages API chat session. Messages accumulate in memory for the
/// lifetime of the session; each turn starts a fresh session, so the agent loop
/// resends its full prompt.
/// </summary>
public sealed class AnthropicChatSession : IChatSession
{
    private static readonly HttpClient Http = new();

    private readonly List<Dictionary<string, string>> _messages = new();
    private readonly string _apiKey;
    private readonly string _model;
    private readonly string _endpoint;

    public AnthropicChatSession(string? apiKey = null, string? model = null, string? baseUrl = null, ILoggerFactory? loggerFactory = null)
    {
        _apiKey = !string.IsNullOrWhiteSpace(apiKey) ? apiKey! : (Environment.GetEnvironmentVariable("ANTHROPIC_API_KEY") ?? string.Empty);
        _model = !string.IsNullOrWhiteSpace(model) ? model! : (Environment.GetEnvironmentVariable("ANTHROPIC_MODEL") ?? string.Empty);
        if (string.IsNullOrWhiteSpace(_model)) _model = "claude-3-5-haiku-latest";
        var resolvedBase = !string.IsNullOrWhiteSpace(baseUrl) ? baseUrl! : (Environment.GetEnvironmentVariable("ANTHROPIC_BASE_URL") ?? string.Empty);
        if (string.IsNullOrWhiteSpace(resolvedBase)) resolvedBase = "https://api.anthropic.com/v1/messages";
        _endpoint = resolvedBase;
    }

    public string ChatUrl => string.Empty;

    public string LastReplyOrigin => "Anthropic";

    public Task<Outcome> SendMessageAsync(string message, IReadOnlyList<SnapshotAttachment> attachments, CancellationToken cancellationToken = default)
    {
        _messages.Add(new Dictionary<string, string> { ["role"] = "user", ["content"] = message ?? string.Empty });
        return Task.FromResult(Outcome.Successful());
    }

    public async Task<Outcome<string>> WaitForReplyAsync(CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(_apiKey))
        {
            return Outcome.Failure<string>(new OutcomeError(
                "ANTHROPIC_API_KEY is not set; cannot call the Anthropic messages API.",
                "KA_ANTHROPIC_NO_KEY", OutcomeErrorType.Failure));
        }

        try
        {
            var payload = new
            {
                model = _model,
                max_tokens = 4096,
                messages = _messages,
            };
            var json = JsonSerializer.Serialize(payload);
            using var request = new HttpRequestMessage(HttpMethod.Post, _endpoint);
            request.Headers.Add("x-api-key", _apiKey);
            request.Headers.Add("anthropic-version", "2023-06-01");
            request.Content = new StringContent(json, Encoding.UTF8, "application/json");

            using var response = await Http.SendAsync(request, cancellationToken).ConfigureAwait(false);
            var body = await response.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);
            if (!response.IsSuccessStatusCode)
            {
                return Outcome.Failure<string>(new OutcomeError(
                    $"Anthropic request failed ({(int)response.StatusCode}): {body}",
                    "KA_ANTHROPIC_HTTP", OutcomeErrorType.Failure));
            }

            using var document = JsonDocument.Parse(body);
            var content = document.RootElement
                .GetProperty("content")[0]
                .GetProperty("text")
                .GetString() ?? string.Empty;

            _messages.Add(new Dictionary<string, string> { ["role"] = "assistant", ["content"] = content });
            return Outcome.Successful<string>(content);
        }
        catch (Exception ex)
        {
            return Outcome.Failure<string>(new OutcomeError(ex));
        }
    }

    public ValueTask DisposeAsync() => ValueTask.CompletedTask;
}
