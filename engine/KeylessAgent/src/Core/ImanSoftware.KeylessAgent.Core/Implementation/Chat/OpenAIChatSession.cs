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
/// One OpenAI chat session. Messages accumulate in memory for the lifetime of the session;
/// each turn starts a fresh session, so the agent loop resends its full prompt.
/// </summary>
public sealed class OpenAIChatSession : IChatSession
{
    private static readonly HttpClient Http = new();

    private readonly List<Dictionary<string, string>> _messages = new();
    private readonly string _apiKey;
    private readonly string _model;
    private readonly string _endpoint;

    public OpenAIChatSession(string? apiKey = null, string? model = null, string? baseUrl = null, ILoggerFactory? loggerFactory = null)
    {
        _apiKey = !string.IsNullOrWhiteSpace(apiKey) ? apiKey! : (Environment.GetEnvironmentVariable("OPENAI_API_KEY") ?? string.Empty);
        _model = !string.IsNullOrWhiteSpace(model) ? model! : (Environment.GetEnvironmentVariable("OPENAI_MODEL") ?? string.Empty);
        if (string.IsNullOrWhiteSpace(_model)) _model = "gpt-4o-mini";
        var resolvedBase = !string.IsNullOrWhiteSpace(baseUrl) ? baseUrl! : (Environment.GetEnvironmentVariable("OPENAI_BASE_URL") ?? string.Empty);
        if (string.IsNullOrWhiteSpace(resolvedBase)) resolvedBase = "https://api.openai.com/v1/chat/completions";
        _endpoint = resolvedBase;
    }

    public string ChatUrl => string.Empty;

    public string LastReplyOrigin => "OpenAI";

    public async Task<Outcome> SendMessageAsync(string message, IReadOnlyList<SnapshotAttachment> attachments, CancellationToken cancellationToken = default)
    {
        _messages.Add(new Dictionary<string, string> { ["role"] = "user", ["content"] = message ?? string.Empty });
        return Outcome.Successful();
    }

    public async Task<Outcome<string>> WaitForReplyAsync(CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(_apiKey))
        {
            return Outcome.Failure<string>(new OutcomeError(
                "OPENAI_API_KEY is not set; cannot call the OpenAI chat completions API.",
                "KA_OPENAI_NO_KEY", OutcomeErrorType.Failure));
        }

        try
        {
            var payload = new
            {
                model = _model,
                messages = _messages,
            };
            var json = JsonSerializer.Serialize(payload);
            using var request = new HttpRequestMessage(HttpMethod.Post, _endpoint);
            request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", _apiKey);
            request.Content = new StringContent(json, Encoding.UTF8, "application/json");

            using var response = await Http.SendAsync(request, cancellationToken).ConfigureAwait(false);
            var body = await response.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);
            if (!response.IsSuccessStatusCode)
            {
                return Outcome.Failure<string>(new OutcomeError(
                    $"OpenAI request failed ({(int)response.StatusCode}): {body}",
                    "KA_OPENAI_HTTP", OutcomeErrorType.Failure));
            }

            using var document = JsonDocument.Parse(body);
            var content = document.RootElement
                .GetProperty("choices")[0]
                .GetProperty("message")
                .GetProperty("content")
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