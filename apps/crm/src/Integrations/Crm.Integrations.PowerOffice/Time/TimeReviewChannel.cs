using System.Buffers.Binary;
using System.IO.Pipes;
using System.Text.Json;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;

namespace Crm.Integrations.PowerOffice.Time;

// The BFF and worker run as the same unprivileged uid on the VPS. Only these two containers
// share the private socket directory. The channel cannot run a tool or commit an entry.
internal enum TimeStep { Start, Callback, Choices, Prepare, Review, Cancel }
internal sealed record TimeChoice(long Id, string Name, bool RequiresExternalComment, bool RequiresInternalComment, bool RequiresProject);
internal sealed record TimeProject(long Id, string Name);
internal sealed record TimeInput(long ActivityId, string? Comment, string? InternalComment, long? ProjectId);
internal sealed record TimeRequest(TimeStep Step, TimeOwner Owner, TimeWork? Work = null, string? State = null, string? Code = null,
    TimeInput? Input = null, Guid? ReviewId = null, string? Search = null);
internal sealed record TimeReply(string? Error = null, Guid? EntryId = null, string? Login = null, TimeChoice[]? Activities = null,
    string? Preview = null, Guid? ReviewId = null, TimeProject[]? Projects = null, DateOnly? WorkDate = null)
{
    public static TimeReply Unavailable => new("unavailable");
    public static TimeReply Expired => new("expired");
}

internal interface ITimeReviewChannel
{
    Task<TimeReply> AskAsync(TimeRequest request, CancellationToken ct);
}

internal sealed class TimeReviewChannel(IOptions<TimeMcpOptions> settings) : ITimeReviewChannel
{
    public async Task<TimeReply> AskAsync(TimeRequest request, CancellationToken ct)
    {
        var config = settings.Value;
        if (!config.Enabled || !Path.IsPathFullyQualified(config.PipePath)) return TimeReply.Unavailable;
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(45));
        try
        {
            await using var pipe = new NamedPipeClientStream(".", config.PipePath, PipeDirection.InOut,
                PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly);
            await pipe.ConnectAsync(2000, timeout.Token);
            await WriteAsync(pipe, request, timeout.Token);
            return await ReadAsync<TimeReply>(pipe, timeout.Token);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException or TimeoutException or OperationCanceledException)
        {
            return TimeReply.Unavailable;
        }
    }

    internal static async Task WriteAsync<T>(Stream stream, T message, CancellationToken ct)
    {
        var bytes = JsonSerializer.SerializeToUtf8Bytes(message);
        var header = new byte[4];
        BinaryPrimitives.WriteInt32BigEndian(header, bytes.Length);
        await stream.WriteAsync(header, ct);
        await stream.WriteAsync(bytes, ct);
    }

    internal static async Task<T> ReadAsync<T>(Stream stream, CancellationToken ct)
    {
        var header = new byte[4];
        await stream.ReadExactlyAsync(header, ct);
        var size = BinaryPrimitives.ReadInt32BigEndian(header);
        if (size is < 1 or > 262144) throw new IOException("Invalid review size.");
        var data = new byte[size];
        await stream.ReadExactlyAsync(data, ct);
        return JsonSerializer.Deserialize<T>(data) ?? throw new JsonException();
    }
}

internal sealed class TimeReviewListener(IOptions<TimeMcpOptions> settings, TimeFlow flow) : BackgroundService
{
    protected override Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var config = settings.Value;
        if (!config.Enabled || !config.Configured || !Path.IsPathFullyQualified(config.PipePath)) return Task.CompletedTask;
        return Task.WhenAll(Enumerable.Range(0, 4).Select(_ => ListenAsync(config.PipePath, stoppingToken)).Append(SweepAsync(stoppingToken)));
    }

    private async Task SweepAsync(CancellationToken ct)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(15));
        while (await timer.WaitForNextTickAsync(ct)) flow.Sweep();
    }

    private async Task ListenAsync(string path, CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try
            {
                await using var pipe = new NamedPipeServerStream(path, PipeDirection.InOut, 4, PipeTransmissionMode.Byte,
                    PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly);
                await pipe.WaitForConnectionAsync(ct);
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
                timeout.CancelAfter(TimeSpan.FromSeconds(44));
                var message = await TimeReviewChannel.ReadAsync<TimeRequest>(pipe, timeout.Token);
                var reply = await flow.HandleAsync(message, timeout.Token);
                await TimeReviewChannel.WriteAsync(pipe, reply, timeout.Token);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException or OperationCanceledException
                or ArgumentException or PlatformNotSupportedException)
            {
                // Missing mount or disconnected client. Leave other jobs running, without logging private request data.
                await Task.Delay(TimeSpan.FromSeconds(2), ct);
            }
        }
    }
}
