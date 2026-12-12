using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;
using Crm.Authorization;
using Crm.Identity.Contracts;
using Crm.Integrations.Core;
using Crm.Integrations.Core.Actions;
using Crm.Integrations.Core.Persistence;
using Crm.SharedKernel.Application;
using Crm.TimeTracking.Contracts;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Crm.Integrations.PowerOffice.Time;

internal sealed class TimeMcpOptions
{
    public bool Enabled { get; set; }
    public bool WriteEnabled { get; set; }
    public bool DryRun { get; set; } = true;
    public string[] WriteAllowedCustomerIds { get; set; } = [];
    public string PipePath { get; set; } = "";
    public string CompanyId { get; set; } = "";
    public string ClientId { get; set; } = "";
    public string ClientSecret { get; set; } = "";
    public Uri? RedirectUri { get; set; }

    public bool Configured => !string.IsNullOrWhiteSpace(CompanyId) && !string.IsNullOrWhiteSpace(ClientId)
        && !string.IsNullOrWhiteSpace(ClientSecret)
        && RedirectUri is { Scheme: "https", UserInfo: "", Fragment: "", Query: "", AbsolutePath: "/signin-poweroffice" };
}

internal sealed class PowerOfficeTimeGate(IOptions<PowerOfficeOptions> api, IOptions<TimeMcpOptions> mcp) : IVendorActionGate
{
    public string System => PowerOfficeTypes.System;

    public VendorActionSwitches Read()
    {
        var o = mcp.Value;
        // The public MCP endpoint serves live Go accounts only. The REST demo client has unrelated customer ids.
        return new(api.Value.Enabled && api.Value.Environment == PowerOfficeEnvironment.Production && o.Enabled && Path.IsPathFullyQualified(o.PipePath),
            o.Configured, api.Value.WriteEnabled && o.WriteEnabled, o.DryRun, o.WriteAllowedCustomerIds, [PowerOfficeTimeAction.Name]);
    }
}

internal sealed record TimeOwner(Guid UserId, Guid SessionId);
internal sealed record TimeWork(Guid Id, Guid UserId, Guid OrganizationId, long Customer, DateOnly Date, decimal Hours, bool Billable,
    string Email, string Revision);

internal sealed class PowerOfficeWork(ITimeTrackingApi time, ExternalLinkService links, IUserDirectory users, IntegrationDbContext db)
{
    public async Task<TimeWork?> ReadAsync(Guid id, Guid employee, CancellationToken ct)
    {
        var row = await time.GetEntryForSendingAsync(id, ct);
        if (row is not { Source: TimeSource.Crm, Hours: > 0 and <= 24 } || row.TechnicianId != employee) return null;
        var customer = await links.FindByEntityAsync(EntityTypes.Organization, row.OrganizationId, PowerOfficeTypes.System, PowerOfficeTypes.Customer, ct);
        if (!long.TryParse(customer?.ExternalId, NumberStyles.None, CultureInfo.InvariantCulture, out var number) || number < 1) return null;
        var person = (await users.GetUsersAsync([employee], ct)).GetValueOrDefault(employee);
        if (person is not { IsActive: true } || string.IsNullOrWhiteSpace(person.Email)) return null;
        var revision = Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(row)));
        return new(id, employee, row.OrganizationId, number, row.WorkDate, row.Hours, row.Billable, person.Email, revision);
    }

    public Task<bool> AlreadySentAsync(Guid entry, bool includeWaiting, CancellationToken ct)
    {
        var target = entry.ToString("D");
        return db.VendorActions.AsNoTracking().AnyAsync(a => a.System == PowerOfficeTypes.System && a.Kind == PowerOfficeTimeAction.Name
            && a.TargetType == "time-entry" && a.TargetId == target &&
            (a.Status == VendorActionStatus.Succeeded || a.Status == VendorActionStatus.Uncertain || a.Status == VendorActionStatus.Skipped
                || (includeWaiting && (a.Status == VendorActionStatus.Queued || a.Status == VendorActionStatus.Sending))), ct);
    }

    public Task<bool> PausedAsync(CancellationToken ct) =>
        db.IntegrationSwitches.AsNoTracking().AnyAsync(s => s.System == PowerOfficeTypes.System && s.IsPaused, ct);
}

internal sealed class PowerOfficeTimeAction(PowerOfficeWork work, ICurrentUser user, IHttpContextAccessor http,
    ITimeReviewChannel channel, TimeReviews reviews, ISessionDirectory sessions, IOptions<TimeMcpOptions> settings) : IVendorActionHandler
{
    public const string Name = "time.record";
    public string System => PowerOfficeTypes.System;
    public string Kind => Name;
    public string TargetType => "time-entry";
    public VendorActionLevel Level => VendorActionLevel.Standard;
    public string Permission => Permissions.TimeOwn;
    public string ReadPermission => Permissions.TimeOwn;
    public bool IsRepeatable => false;
    public bool OwnerOnly => true;

    public async Task<VendorActionPlan> PlanAsync(VendorActionRequest request, CancellationToken ct)
    {
        var owner = TimeEndpoints.Owner(http.HttpContext, user);
        if (owner is null || !Guid.TryParse(request.TargetId, out var id) ||
            await work.ReadAsync(id, owner.UserId, ct) is not { } row) return VendorActionPlan.NotFound;
        var target = new VendorActionTarget(TargetType, id.ToString("D"), FormattableString.Invariant($"{row.Date:yyyy-MM-dd} · {row.Hours:0.##} h"),
            row.OrganizationId, null, row.Customer.ToString(CultureInfo.InvariantCulture), null);
        if (await work.AlreadySentAsync(id, true, ct))
            return VendorActionPlan.Blocked(target, "VND_POWER_ALREADY", "Check the existing PowerOffice action before sending these hours.");
        if (!request.Parameters.TryGetProperty("reviewId", out var key) || key.ValueKind != JsonValueKind.String || !key.TryGetGuid(out var reviewId)
            || (await channel.AskAsync(new(TimeStep.Review, owner, row, ReviewId: reviewId), ct)).ReviewId != reviewId)
            return VendorActionPlan.Blocked(target, "VND_POWER_EXPIRED", "The PowerOffice review expired or the entry changed. Start a new review.");

        // Only an opaque, one-use review id goes to the action log. Provider data never enters the durable queue.
        var canonical = VendorActionRules.Canonical(new Dictionary<string, object?>
        {
            ["reviewId"] = reviewId, ["dryRun"] = settings.Value.DryRun,
        });
        return new(target, [], null, canonical);
    }

    public async Task<VendorActionResult> ExecuteAsync(VendorActionContext context, CancellationToken ct)
    {
        // The unique Sending index serializes concurrent commands for this target. Recheck the outcome under that lock.
        if (!Guid.TryParse(context.Action.TargetId, out var id) || !context.Parameters.TryGetProperty("reviewId", out var key)
            || !key.TryGetGuid(out var reviewId) || reviews.Take(reviewId) is not { } review
            || context.Simulate != context.Parameters.GetProperty("dryRun").GetBoolean()
            || review.Work.Id != id || review.Work.UserId != context.Action.RequestedBy
            || await work.ReadAsync(id, review.Work.UserId, ct) != review.Work)
            return VendorActionResult.Rejected("VND_POWER_EXPIRED", "PowerOffice review expired or the entry changed. Nothing was sent.");
        var session = await sessions.GetAsync(review.Owner.UserId, review.Owner.SessionId, ct);
        if (!session.IsActive || !session.SessionOpen || !Permissions.ForRoles(session.Roles).Contains(Permissions.TimeOwn))
            return VendorActionResult.Rejected("VND_POWER_EXPIRED", "Your CRM session or access changed. Nothing was sent.");
        if (await work.AlreadySentAsync(id, false, ct))
            return VendorActionResult.Rejected("VND_POWER_ALREADY", "Check the existing PowerOffice action before sending these hours.");
        if (context.Simulate)
            return VendorActionResult.Simulated("VND_POWER_TEST", "The PowerOffice preview was verified. No hours were sent.");
        return await review.CommitAsync(ct);
    }
}
