using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using Crm.Integrations.Core.Actions;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Options;

namespace Crm.Integrations.PowerOffice.Time;

// Worker only. A login is for one employee, one CRM session, one saved time entry and one review.
// There is no refresh token, shared service identity or persisted OAuth grant.
internal sealed class TimeFlow(IOptions<TimeMcpOptions> options, IHttpClientFactory clients, TimeProvider clock, TimeReviews reviews)
{
    public const string Client = "poweroffice-time-mcp";
    private const string Authority = "https://pogo-mcp-prod.oauth.connect.visma.com/connect/";
    private readonly TimeMcpOptions config = options.Value;

    private sealed record Login(TimeOwner Owner, TimeWork Work, string Verifier, DateTimeOffset Until);
    private sealed record Visit(TimeWork Work, GoMcp Go, DateTimeOffset Until, TimeChoice[] Activities)
    {
        public TimeProject[] Projects { get; set; } = [];
    }

    private readonly ConcurrentDictionary<string, Login> pending = new();
    private readonly ConcurrentDictionary<TimeOwner, Visit> visits = new();

    public void Sweep()
    {
        var now = clock.GetUtcNow();
        foreach (var pair in pending.Where(p => p.Value.Until <= now)) pending.TryRemove(pair);
        foreach (var pair in visits.Where(p => p.Value.Until <= now)) visits.TryRemove(pair);
        reviews.Sweep();
    }

    public async Task<TimeReply> HandleAsync(TimeRequest request, CancellationToken ct)
    {
        if (!config.Configured || !config.Enabled) return TimeReply.Unavailable;
        Sweep();
        try
        {
            if (request.Step == TimeStep.Callback) return await CallbackAsync(request, ct);
            if (request.Work is not { } work || work.UserId != request.Owner.UserId || request.Owner.SessionId == Guid.Empty)
                return TimeReply.Expired;
            if (request.Step == TimeStep.Review)
                return reviews.Matches(request.ReviewId, request.Owner, work) ? new(ReviewId: request.ReviewId) : TimeReply.Expired;
            if (request.Step == TimeStep.Start) return Start(request.Owner, work);
            if (request.Step == TimeStep.Cancel)
            {
                foreach (var pair in pending.Where(p => p.Value.Owner == request.Owner && p.Value.Work == work)) pending.TryRemove(pair);
                if (visits.TryGetValue(request.Owner, out var current) && current.Work == work)
                    visits.TryRemove(new KeyValuePair<TimeOwner, Visit>(request.Owner, current));
                reviews.Cancel(request.Owner, work);
                return new();
            }

            if (!visits.TryGetValue(request.Owner, out var visit) || visit.Work != work) return TimeReply.Expired;
            if (request.Step == TimeStep.Choices)
            {
                if (!string.IsNullOrWhiteSpace(request.Search))
                {
                    var projects = await visit.Go.CallAsync("projects_search", new JsonObject
                    {
                        ["clientId"] = config.CompanyId, ["query"] = request.Search, ["maxResults"] = 20,
                    }, ct);
                    visit.Projects = GoTimeData.Projects(projects, work.Customer);
                }
                return new(Activities: visit.Activities, Projects: visit.Projects);
            }
            if (request.Step != TimeStep.Prepare || request.Input is not { } input) return TimeReply.Expired;
            var args = GoTimeData.Arguments(config.CompanyId, work, input, visit.Activities, visit.Projects);
            if (args == null) return new("invalid");
            if (!visits.TryRemove(new KeyValuePair<TimeOwner, Visit>(request.Owner, visit))) return TimeReply.Expired;

            var answer = await visit.Go.CallAsync("time_entries_create", args, ct);
            var (preview, confirmation) = GoTimeData.Preview(answer);
            if (visit.Until <= clock.GetUtcNow()) return TimeReply.Expired;
            var id = reviews.Add(new(request.Owner, work, visit.Until, async token =>
            {
                // Reuse the exact previewed arguments. Only this callback, owned by the action runner, can add confirmation.
                args["confirmationToken"] = confirmation;
                var result = await visit.Go.CallAsync("time_entries_create", args, token);
                return GoTimeData.Outcome(result);
            }));
            return new(Preview: preview, ReviewId: id);
        }
        catch (Exception ex) when (ex is not OperationCanceledException || !ct.IsCancellationRequested)
        {
            // Neither provider errors nor response text are safe to include in logs or problem details.
            return TimeReply.Unavailable;
        }
    }

    private TimeReply Start(TimeOwner owner, TimeWork work)
    {
        if (pending.Count + visits.Count >= 500) return TimeReply.Unavailable;
        foreach (var pair in pending.Where(p => p.Value.Owner == owner)) pending.TryRemove(pair);
        visits.TryRemove(owner, out _);
        var state = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(32));
        var verifier = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(32));
        pending[state] = new(owner, work, verifier, clock.GetUtcNow().AddMinutes(5));
        var url = QueryHelpers.AddQueryString(Authority + "authorize", new Dictionary<string, string?>
        {
            ["response_type"] = "code", ["response_mode"] = "form_post", ["client_id"] = config.ClientId, ["redirect_uri"] = config.RedirectUri!.AbsoluteUri,
            ["scope"] = "goassistant-mcp-prod:mcp", ["state"] = state, ["resource"] = GoMcp.Resource,
            ["code_challenge_method"] = "S256", ["code_challenge"] = WebEncoders.Base64UrlEncode(SHA256.HashData(Encoding.ASCII.GetBytes(verifier))),
        });
        return new(Login: url);
    }

    private async Task<TimeReply> CallbackAsync(TimeRequest request, CancellationToken ct)
    {
        if (request.State is not { } state || string.IsNullOrWhiteSpace(request.Code)
            || !pending.TryGetValue(state, out var login) || login.Owner != request.Owner
            || !pending.TryRemove(new KeyValuePair<string, Login>(state, login))) return TimeReply.Expired;
        var client = clients.CreateClient(Client);
        using var content = new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["grant_type"] = "authorization_code", ["client_id"] = config.ClientId, ["client_secret"] = config.ClientSecret,
            ["code_verifier"] = login.Verifier, ["code"] = request.Code, ["resource"] = GoMcp.Resource,
            ["redirect_uri"] = config.RedirectUri!.AbsoluteUri,
        });
        using var response = await client.PostAsync(new Uri(Authority + "token"), content, ct);
        response.EnsureSuccessStatusCode();
        var payload = JsonNode.Parse(await response.Content.ReadAsStringAsync(ct));
        if (payload?["access_token"]?.GetValue<string>() is not { Length: > 0 } bearer ||
            !string.Equals(payload["token_type"]?.GetValue<string>(), "Bearer", StringComparison.OrdinalIgnoreCase) ||
            payload["expires_in"]?.GetValue<int>() is not > 30) return TimeReply.Expired;
        var until = clock.GetUtcNow().AddSeconds(Math.Min(300, payload["expires_in"]!.GetValue<int>() - 20));
        var go = new GoMcp(client, bearer);
        await go.InitializeAsync(ct);
        var me = await go.CallAsync("me_overview", new JsonObject { ["clientId"] = config.CompanyId }, ct);
        if (!GoTimeData.Matches(me, config.CompanyId, login.Work.Email)) return new("identity");
        var choices = await go.CallAsync("time_activities_list", new JsonObject { ["clientId"] = config.CompanyId }, ct);
        visits[request.Owner] = new(login.Work, go, until, GoTimeData.Activities(choices));
        return new(EntryId: login.Work.Id);
    }
}

internal sealed record TimeReview(TimeOwner Owner, TimeWork Work, DateTimeOffset Until, Func<CancellationToken, Task<VendorActionResult>> CommitAsync);

internal sealed class TimeReviews(TimeProvider clock)
{
    private readonly ConcurrentDictionary<Guid, TimeReview> items = new();

    public Guid Add(TimeReview review)
    {
        var id = Guid.NewGuid();
        items[id] = review;
        return id;
    }

    public void Cancel(TimeOwner owner, TimeWork work)
    {
        foreach (var item in items.Where(i => i.Value.Owner == owner && i.Value.Work == work)) items.TryRemove(item);
    }

    public void Sweep()
    {
        foreach (var item in items.Where(i => i.Value.Until <= clock.GetUtcNow())) items.TryRemove(item);
    }

    public bool Matches(Guid? id, TimeOwner owner, TimeWork work) => id.HasValue && items.TryGetValue(id.Value, out var review)
        && review.Owner == owner && review.Work == work && review.Until > clock.GetUtcNow();

    public TimeReview? Take(Guid id) => items.TryRemove(id, out var review) && review.Until > clock.GetUtcNow() ? review : null;
}
