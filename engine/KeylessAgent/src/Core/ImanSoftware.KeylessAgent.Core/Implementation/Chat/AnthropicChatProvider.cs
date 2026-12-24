using ImanSoftware.KeylessAgent.Abstractions.Models.Chat;
using ImanSoftware.KeylessAgent.Abstractions.Services;
using ImanSoftware.Outcomes;
using Microsoft.Extensions.Logging;

namespace ImanSoftware.KeylessAgent.Core.Implementation.Chat;

/// <summary>
/// Chat provider that talks to the Anthropic Messages API instead of the
/// DeepSeek web UI. DeepSeek stays the default; selected via the provider setting.
/// </summary>
public sealed class AnthropicChatProvider : IChatProvider
{
    private readonly ILoggerFactory? _loggerFactory;
    private readonly string _apiKey;
    private readonly string _model;
    private readonly string _baseUrl;

    public AnthropicChatProvider(string? apiKey = null, string? model = null, string? baseUrl = null, ILoggerFactory? loggerFactory = null)
    {
        _loggerFactory = loggerFactory;
        _apiKey = apiKey ?? string.Empty;
        _model = model ?? string.Empty;
        _baseUrl = baseUrl ?? string.Empty;
    }

    public Task<Outcome<IChatSession>> StartSessionAsync(ChatSessionOptions options, CancellationToken cancellationToken = default)
    {
        var session = new AnthropicChatSession(_apiKey, _model, _baseUrl, _loggerFactory);
        return Task.FromResult(Outcome.Successful<IChatSession>(session));
    }
}
