using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Crm.Integrations.PowerOffice.Time;

// Streamable HTTP, single request/response. No generic tool proxy, redirects, retries or automatic SSE reconnection.
internal sealed class GoMcp(HttpClient client, string access)
{
    public const string Resource = "https://mcp.poweroffice.net/mcp";
    private const string Version = "2025-06-18";
    private string? session;
    private string? protocol;

    public async Task InitializeAsync(CancellationToken ct)
    {
        var hello = await SendAsync("initialize", new
        {
            protocolVersion = Version, capabilities = new { }, clientInfo = new { name = "Parasoll", version = "1.0" },
        }, ct);
        protocol = hello["protocolVersion"]?.GetValue<string>();
        if (protocol is not (Version or "2025-11-25")) throw new InvalidDataException();
        await SendAsync("notifications/initialized", new { }, ct, notification: true);
    }

    public async Task<JsonObject> CallAsync(string name, JsonObject arguments, CancellationToken ct)
    {
        if (name is not ("me_overview" or "time_activities_list" or "projects_search" or "time_entries_create"))
            throw new InvalidOperationException();
        var result = await SendAsync("tools/call", new { name, arguments }, ct);
        if (result["isError"]?.GetValue<bool>() == true) throw new InvalidDataException();
        if (result["structuredContent"] is JsonObject data) return data;
        if (result["content"] is JsonArray { Count: 1 } parts && parts[0]?["type"]?.GetValue<string>() == "text"
            && JsonNode.Parse(parts[0]!["text"]!.GetValue<string>()) is JsonObject parsed) return parsed;
        throw new InvalidDataException();
    }

    private async Task<JsonObject> SendAsync(string method, object parameters, CancellationToken ct, bool notification = false)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(20));
        var id = Guid.NewGuid().ToString("N");
        using var request = new HttpRequestMessage(HttpMethod.Post, Resource);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", access);
        request.Headers.Accept.ParseAdd("application/json, text/event-stream");
        if (protocol is not null) request.Headers.Add("MCP-Protocol-Version", protocol);
        if (session is not null) request.Headers.Add("Mcp-Session-Id", session);
        request.Content = notification
            ? JsonContent.Create(new { jsonrpc = "2.0", method, @params = parameters })
            : JsonContent.Create(new { jsonrpc = "2.0", id, method, @params = parameters });
        using var response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
        response.EnsureSuccessStatusCode();
        if (notification) return [];
        if (method == "initialize" && response.Headers.TryGetValues("Mcp-Session-Id", out var ids)) session = ids.Single();
        await using var stream = await response.Content.ReadAsStreamAsync(timeout.Token);
        return await ReadResponseAsync(stream, response.Content.Headers.ContentType?.MediaType, id, timeout.Token);
    }

    internal static async Task<JsonObject> ReadResponseAsync(Stream stream, string? type, string id, CancellationToken ct)
    {
        if (type is not ("application/json" or "text/event-stream")) throw new InvalidDataException();
        using var reader = new StreamReader(stream, Encoding.UTF8, leaveOpen: true);
        var buffer = new char[4096];
        var raw = new StringBuilder();
        var data = new StringBuilder();
        var total = 0;
        while (await reader.ReadAsync(buffer.AsMemory(), ct) is var length && length > 0)
        {
            total += length;
            if (total > 1_048_576) throw new InvalidDataException();
            if (type == "application/json")
            {
                raw.Append(buffer, 0, length);
                continue;
            }

            // SSE may split an event anywhere, or deliver notifications before the actual response.
            for (var index = 0; index < length; index++)
            {
                if (buffer[index] != '\n')
                {
                    raw.Append(buffer[index]);
                    continue;
                }

                var line = raw.ToString().TrimEnd('\r');
                raw.Clear();
                if (line.StartsWith("data:", StringComparison.Ordinal))
                    data.AppendLine(line[5..].TrimStart(' '));
                if (line.Length != 0 || data.Length == 0) continue;
                var value = Match(data.ToString(), id);
                if (value != null) return value;
                data.Clear();
            }
        }
        if (type == "application/json" && Match(raw.ToString(), id) is { } result) return result;
        throw new InvalidDataException();
    }

    private static JsonObject? Match(string json, string id)
    {
        var message = JsonNode.Parse(json)?.AsObject() ?? throw new InvalidDataException();
        if (message["jsonrpc"]?.GetValue<string>() != "2.0" || message["id"]?.GetValue<string>() != id) return null;
        if (message["error"] != null || message["result"] is not JsonObject result) throw new InvalidDataException();
        return result;
    }
}
