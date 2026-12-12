using System.Buffers.Binary;
using System.IO.Pipes;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;

namespace Crm.Integrations.Core.Assistant;

internal sealed record DraftCall(DraftRequest? Draft);
internal interface IDraftChannel
{
    Task<DraftReply> ExchangeAsync(DraftRequest? request, CancellationToken token);
}

// Dedicated private local pipe on the existing Web/Worker tmpfs. No credentials travel through it.
internal sealed class DraftChannel(IConfiguration configuration) : IDraftChannel
{
    internal const string Socket = "/run/parasol-time/assistant.sock";

    public async Task<DraftReply> ExchangeAsync(DraftRequest? request, CancellationToken token)
    {
        if (!configuration.GetValue<bool>(DraftProvider.Section + ":Enabled") || !OperatingSystem.IsLinux()) return new();
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
        timeout.CancelAfter(TimeSpan.FromSeconds(45));
        try
        {
            await using var pipe = new NamedPipeClientStream(".", Socket, PipeDirection.InOut, PipeOptions.CurrentUserOnly | PipeOptions.Asynchronous);
            await pipe.ConnectAsync(2000, timeout.Token);
            await SendAsync(pipe, new DraftCall(request), timeout.Token);
            return await ReadAsync<DraftReply>(pipe, timeout.Token);
        }
        catch (Exception ex) when (ex is IOException or JsonException or TimeoutException or OperationCanceledException or UnauthorizedAccessException)
        {
            return new();
        }
    }

    internal static async Task SendAsync<T>(Stream stream, T data, CancellationToken ct)
    {
        var payload = JsonSerializer.SerializeToUtf8Bytes(data);
        var prefix = new byte[4];
        BinaryPrimitives.WriteInt32BigEndian(prefix, payload.Length);
        await stream.WriteAsync(prefix, ct);
        await stream.WriteAsync(payload, ct);
    }

    internal static async Task<T> ReadAsync<T>(Stream stream, CancellationToken ct)
    {
        var prefix = new byte[4];
        await stream.ReadExactlyAsync(prefix, ct);
        var length = BinaryPrimitives.ReadInt32BigEndian(prefix);
        if (length is < 1 or > 65536) throw new IOException("Invalid message length");
        var data = new byte[length];
        await stream.ReadExactlyAsync(data, ct);
        return JsonSerializer.Deserialize<T>(data) ?? throw new JsonException();
    }
}

internal sealed class DraftListener(IConfiguration config, DraftProvider provider) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!OperatingSystem.IsLinux() || !config.GetValue<bool>(DraftProvider.Section + ":Enabled")
            || config.GetValue<bool>("Maintenance:ForceReadOnly")) return;
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await using var pipe = new NamedPipeServerStream(DraftChannel.Socket, PipeDirection.InOut, 1, PipeTransmissionMode.Byte,
                    PipeOptions.CurrentUserOnly | PipeOptions.Asynchronous);
                await pipe.WaitForConnectionAsync(stoppingToken);
                using var budget = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
                budget.CancelAfter(TimeSpan.FromSeconds(42));
                var call = await DraftChannel.ReadAsync<DraftCall>(pipe, budget.Token);
                var result = await provider.AskAsync(call.Draft, budget.Token);
                await DraftChannel.SendAsync(pipe, result, budget.Token);
            }
            catch (Exception) when (!stoppingToken.IsCancellationRequested)
            {
                // Exceptions may include API keys, upstream bodies or input. Fail the one request without logging them.
                await Task.Delay(TimeSpan.FromSeconds(1), stoppingToken);
            }
        }
    }
}
