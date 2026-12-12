using System.Globalization;
using Crm.Authorization;
using Crm.Infrastructure.Http;
using FluentValidation;
using Crm.Integrations.Core.Actions;
using Crm.SharedKernel.Application;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Caching.Memory;

namespace Crm.Integrations.PowerOffice.Time;

internal sealed class TimeInputValidator : AbstractValidator<TimeInput>
{
    public TimeInputValidator()
    {
        RuleFor(input => input.ActivityId).GreaterThan(0);
        RuleFor(input => input.ProjectId).GreaterThan(0).When(input => input.ProjectId.HasValue);
        RuleFor(input => input.Comment).MaximumLength(1000);
        RuleFor(input => input.InternalComment).MaximumLength(1000);
    }
}

// A cross-site OAuth form POST cannot carry the CRM's Strict session cookie. The anonymous return
// deposits a one-use code for a state that this browser started, then navigates from our own origin.
// The authenticated finish must match the initiating employee and CRM session before exchange.
internal sealed class TimeReturns : IDisposable
{
    private readonly MemoryCache cache = new(new MemoryCacheOptions { SizeLimit = 512 });
    private readonly object sync = new();

    public void Begin(TimeOwner owner, string login)
    {
        var url = new Uri(login);
        var state = QueryHelpers.ParseQuery(url.Query)["state"].ToString();
        if (state.Length is < 32 or > 128) throw new InvalidDataException();
        cache.Set(state, owner, new MemoryCacheEntryOptions().SetSize(1).SetAbsoluteExpiration(TimeSpan.FromMinutes(5)));
    }

    public Guid? Receive(string state, string code)
    {
        lock (sync)
        {
            if (string.IsNullOrEmpty(state) || code.Length is < 1 or > 4096 || cache.Get<TimeOwner>(state) is not { } owner) return null;
            cache.Remove(state);
            var id = Guid.NewGuid();
            cache.Set(id, new TimeRequest(TimeStep.Callback, owner, State: state, Code: code),
                new MemoryCacheEntryOptions().SetSize(1).SetAbsoluteExpiration(TimeSpan.FromMinutes(1)));
            return id;
        }
    }

    public TimeRequest? Take(TimeOwner owner, Guid id)
    {
        lock (sync)
        {
            if (cache.Get<TimeRequest>(id) is not { } request || owner != request.Owner) return null;
            cache.Remove(id);
            return request;
        }
    }

    public void Dispose() => cache.Dispose();
}

public static class TimeEndpoints
{
    internal static TimeOwner? Owner(HttpContext? http, ICurrentUser user) =>
        user.UserId is { } id && Guid.TryParse(http?.User.FindFirst("crm_sid")?.Value, out var session)
            ? new(id, session) : null;

    public static IEndpointRouteBuilder MapPowerOfficeTime(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/v1/time/poweroffice").WithTags("Time");
        app.MapPost("/signin-poweroffice", async (HttpContext http, TimeReturns returns, CancellationToken ct) =>
        {
            http.Response.Headers.CacheControl = "no-store";
            http.Response.Headers["Referrer-Policy"] = "no-referrer";
            var target = "/time?powerOffice=failed";
            if (http.Request.ContentType?.StartsWith("application/x-www-form-urlencoded", StringComparison.OrdinalIgnoreCase) == true
                && http.Request.ContentLength is > 0 and <= 16384)
            {
                var form = await http.Request.ReadFormAsync(ct);
                if (returns.Receive(form["state"].ToString(), form["code"].ToString()) is { } id)
                    target = $"/api/v1/time/poweroffice/finish/{id:D}";
            }
            // No provider input in the document, only a fixed local path and an opaque CRM reference.
            return Results.Content($"<!doctype html><html lang='en'><head><meta http-equiv='refresh' content='0;url={target}'><title>Parasoll</title></head>" +
                $"<body><a href='{target}'>Continue to Parasoll</a></body></html>", "text/html");
        }).AllowAnonymous();

        group.MapGet("/finish/{ticket:guid}", async (HttpContext http, Guid ticket, TimeReturns returns, ICurrentUser user,
            ITimeReviewChannel channel, CancellationToken ct) =>
        {
            http.Response.Headers.CacheControl = "no-store";
            http.Response.Headers["Referrer-Policy"] = "no-referrer";
            if (Owner(http, user) is { } owner && returns.Take(owner, ticket) is { } request)
            {
                var reply = await channel.AskAsync(request, ct);
                if (reply.EntryId is { } id) return Results.LocalRedirect($"/time?powerOffice={id:D}");
            }
            return Results.LocalRedirect("/time?powerOffice=failed");
        }).RequirePermission(Permissions.TimeOwn);

        // Only prepare accepts JSON. A body binding on the other routes would make a browser's
        // bodyless POST lose route selection to the generic API fallback.
        group.MapPost("/{id:guid}/start", (Guid id, HttpContext http, TimeRequestHandler handler, CancellationToken ct) =>
            handler.HandleAsync(id, TimeStep.Start, http, ct)).RequirePermission(Permissions.TimeOwn);
        group.MapPost("/{id:guid}/choices", (Guid id, string? search, HttpContext http, TimeRequestHandler handler, CancellationToken ct) =>
            handler.HandleAsync(id, TimeStep.Choices, http, ct, search: search)).RequirePermission(Permissions.TimeOwn);
        group.MapPost("/{id:guid}/cancel", (Guid id, HttpContext http, TimeRequestHandler handler, CancellationToken ct) =>
            handler.HandleAsync(id, TimeStep.Cancel, http, ct)).RequirePermission(Permissions.TimeOwn);
        group.MapPost("/{id:guid}/prepare", (Guid id, TimeInput input, HttpContext http, TimeRequestHandler handler, CancellationToken ct) =>
            handler.HandleAsync(id, TimeStep.Prepare, http, ct, input)).Validate<TimeInput>().RequirePermission(Permissions.TimeOwn);
        return app;
    }
}

internal sealed class TimeRequestHandler(ICurrentUser user, PowerOfficeWork work, PowerOfficeTimeGate gate,
    ITimeReviewChannel channel, TimeReturns returns)
{
    public async Task<IResult> HandleAsync(Guid id, TimeStep operation, HttpContext http, CancellationToken ct,
        TimeInput? input = null, string? search = null)
    {
        http.Response.Headers.CacheControl = "no-store";
        if (TimeEndpoints.Owner(http, user) is not { } owner) return Results.Forbid();
        if (search?.Length > 120) return Results.BadRequest();
        var switches = gate.Read();
        if (!switches.Enabled) return Results.NotFound();
        if (await work.ReadAsync(id, owner.UserId, ct) is not { } row) return Results.Ok(new TimeReply("unlinked"));
        if (VendorActionRules.CheckSwitches(switches, PowerOfficeTimeAction.Name, row.Customer.ToString(CultureInfo.InvariantCulture), false) != null
            || await work.PausedAsync(ct)) return Results.Ok(TimeReply.Unavailable);
        if (await work.AlreadySentAsync(id, true, ct)) return Results.Ok(new TimeReply("already"));
        var answer = await channel.AskAsync(new(operation, owner, row, Input: input, Search: search), ct);
        if (operation == TimeStep.Start && answer.Login != null) returns.Begin(owner, answer.Login);
        // Only the employee's scoped timesheet can supply display details. Return the day to locate the row after OAuth.
        return Results.Ok(operation == TimeStep.Choices && answer.Activities != null ? answer with { WorkDate = row.Date } : answer);
    }
}
