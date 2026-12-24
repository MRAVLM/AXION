using ImanSoftware.KeylessAgent.Abstractions.Models.Chat;
using ImanSoftware.KeylessAgent.Abstractions.Services;
using ImanSoftware.Outcomes;
using Microsoft.Extensions.Logging;

namespace ImanSoftware.KeylessAgent.Core.Implementation.Chat;

/// <summary>
/// Chat provider that talks to the OpenAI chat completions API instead of the
/// DeepSeek web UI. Keeps DeepSeek as the default; selected via the provider setting.
/// </summary>
public sealed class OpenAIChatProvider : IChatProvider
{
    private readonly ILoggerFactory? _loggerFactory;
    private readonly string _apiKey;
    private readonly string _model;
    private readonly string _baseUrl;

    public OpenAIChatProvider(string? apiKey = null, string? model = null, string? baseUrl = null, ILoggerFactory? loggerFactory = null)
    {
        _loggerFactory = loggerFactory;
        _apiKey = apiKey ?? string.Empty;
        _model = model ?? string.Empty;
        _baseUrl = baseUrl ?? string.Empty;
    }

    public Task<Outcome<IChatSession>> StartSessionAsync(ChatSessionOptions options, CancellationToken cancellationToken = default)
    {
        var session = new OpenAIChatSession(_apiKey, _model, _baseUrl, _loggerFactory);
        return Task.FromResult(Outcome.Successful<IChatSession>(session));
    }
}