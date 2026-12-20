using System.Text;
using System.Text.Json;
using Axion.Host;

// stdout is reserved for the JSON protocol. Redirect any stray Console.Write* calls to stderr.
var protocolOut = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true, NewLine = "\n" };
var protocolIn = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
Console.SetOut(Console.Error);

await using var server = new ProtocolServer(protocolIn, protocolOut);
using var shutdown = new CancellationTokenSource();
Console.CancelKeyPress += (_, eventArgs) =>
{
    eventArgs.Cancel = true;
    shutdown.Cancel();
};

try
{
    await server.RunAsync(shutdown.Token).ConfigureAwait(false);
}
catch (OperationCanceledException)
{
    // Normal shutdown.
}
finally
{
    await server.DisposeAsync().ConfigureAwait(false);
}

return 0;

namespace Axion.Host
{
    /// <summary>An error returned to the desktop client in a structured response.</summary>
    public sealed class RpcException : Exception
    {
        public RpcException(string code, string message) : base(message)
        {
            Code = code;
        }

        public string Code { get; }
    }
}
