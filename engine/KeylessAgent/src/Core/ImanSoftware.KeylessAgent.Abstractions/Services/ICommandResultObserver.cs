using ImanSoftware.KeylessAgent.Abstractions.Models.Execution;

namespace ImanSoftware.KeylessAgent.Abstractions.Services;

/// <summary>
/// Optional capability a host UI can implement to receive the full result of every executed
/// AgentScript command (command output, exit code, duration, file target, failure reason).
/// Core checks for this interface at runtime so existing UIs keep working unchanged.
/// </summary>
public interface ICommandResultObserver
{
    /// <summary>
    /// Called once per executed command after it finishes.
    /// </summary>
    /// <param name="result">The command result, including process output for runcommand.</param>
    void ShowCommandResult(CommandExecutionResult result);
}
