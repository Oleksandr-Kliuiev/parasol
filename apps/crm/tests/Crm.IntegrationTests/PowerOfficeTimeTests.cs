using System.Globalization;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Crm.Authorization;
using Crm.Integrations.Core;
using Crm.Identity.Contracts;
using Crm.Integrations.Core.Actions;
using Crm.Integrations.Core.Persistence;
using Crm.Integrations.PowerOffice;
using Crm.Integrations.PowerOffice.Time;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Crm.IntegrationTests;

public sealed class PowerOfficeTimeTests(CrmWebFactory factory)
{
    // Exercise the BFF with real CRM cookies, SQL receipts, command queue and runner. Only the review channel
    // is replaced. The worker-side protocol and the real local pipe are exercised in PowerOfficeTimeFlowTests.
    [Fact]
    public async Task Only_the_initiating_browser_can_finish_the_login_and_one_confirmed_command_consumes_the_review()
    {
        var ct = TestContext.Current.CancellationToken;
        var ring = Directory.CreateTempSubdirectory("crm-time-");
        try
        {
            var time = ManualTimeProvider.InThePast();
            await using var host = new SessionHost(factory, time, ring.FullName, Guid.NewGuid().ToString(), Guid.NewGuid().ToString(), null,
                services: services =>
                {
                    services.PostConfigure<PowerOfficeOptions>(o => { o.Environment = PowerOfficeEnvironment.Production; o.Enabled = true; o.WriteEnabled = true; });
                    services.PostConfigure<TimeMcpOptions>(o =>
                    {
                        o.Enabled = true;
                        o.PipePath = Path.Combine(ring.FullName, "stub.sock");
                        o.CompanyId = "synthetic";
                        o.ClientId = "synthetic";
                        o.ClientSecret = Guid.NewGuid().ToString();
                        o.RedirectUri = new Uri("https://example.invalid/signin-poweroffice");
                        o.DryRun = false;
                        o.WriteEnabled = true;
                    });
                    services.AddSingleton<ITimeReviewChannel, SyntheticChannel>();
                });
            var actor = Guid.NewGuid().ToString();
            var (client, _) = await host.SignInAsync(actor, CrmRoles.Technician);
            var (anotherSession, _) = await host.SignInAsync(actor, CrmRoles.Technician);
            var (other, _) = await host.SignInAsync(Guid.NewGuid().ToString(), CrmRoles.Technician);
            var org = await SourceTaskTestSupport.Organization(factory);
            await using var scope = host.Services.CreateAsyncScope();
            var number = Random.Shared.NextInt64(100000000, 900000000).ToString(CultureInfo.InvariantCulture);
            (await scope.ServiceProvider.GetRequiredService<ExternalLinkService>().LinkAsync(
                EntityTypes.Organization, org, "poweroffice", "Customer", number, LinkMethod.Manual, null, ct)).IsSuccess.ShouldBeTrue();

            var saved = await client.PostAsJsonAsync("/api/v1/time/entries",
                TaskTimeEntryTests.Request(org, null, null) with { ClientRequestId = Guid.NewGuid() }, ct);
            saved.StatusCode.ShouldBe(HttpStatusCode.Created);
            var entry = (await saved.ReadJsonAsync()).GetProperty("id").GetGuid();
            var path = $"/api/v1/time/poweroffice/{entry:D}/";
            var channel = (SyntheticChannel)host.Services.GetRequiredService<ITimeReviewChannel>();
            var gate = host.Services.GetRequiredService<PowerOfficeTimeGate>().Read();
            gate.Enabled.ShouldBeTrue();
            gate.WriteEnabled.ShouldBeTrue();
            gate.Configured.ShouldBeTrue();
            var started = await client.PostAsync(path + "start", null, ct);
            started.StatusCode.ShouldBe(HttpStatusCode.OK);
            started.Headers.CacheControl!.NoStore.ShouldBeTrue();
            (await started.ReadJsonAsync()).GetProperty("login").GetString().ShouldNotBeNull().ShouldContain(channel.State);
            var code = Guid.NewGuid().ToString();
            using var callback = host.Client();
            callback.DefaultRequestHeaders.Remove("X-CSRF");
            using var form = new FormUrlEncodedContent(new Dictionary<string, string> { ["state"] = channel.State, ["code"] = code });
            var result = await callback.PostAsync("/signin-poweroffice", form, ct);
            var html = await result.Content.ReadAsStringAsync(ct);
            html.ShouldNotContain(code);
            const string finish = "/api/v1/time/poweroffice/finish/";
            html.ShouldContain(finish);
            var local = finish + html.Split(finish)[1][..36];
            (await anotherSession.GetAsync(local, ct)).Headers.Location!.OriginalString.ShouldBe("/time?powerOffice=failed");
            (await client.GetAsync(local, ct)).Headers.Location!.OriginalString.ShouldBe($"/time?powerOffice={entry:D}");
            (await client.GetAsync(local, ct)).Headers.Location!.OriginalString.ShouldBe("/time?powerOffice=failed");
            (await client.PostAsync(path + "choices", null, ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
            (await client.PostAsJsonAsync(path + "prepare", new { activityId = 0 }, ct)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
            var prepared = await client.PostAsJsonAsync(path + "prepare", new { activityId = 12, comment = "Synthetic note" }, ct);
            prepared.StatusCode.ShouldBe(HttpStatusCode.OK);
            var reviewId = (await prepared.ReadJsonAsync()).GetProperty("reviewId").GetGuid();
            var body = new { system = "poweroffice", kind = "time.record", targetType = "time-entry", targetId = entry.ToString("D"), parameters = new { reviewId } };
            var preview = await (await client.PostAsJsonAsync("/api/v1/actions/preview", body, ct)).ReadJsonAsync();
            var token = preview.GetProperty("previewToken").GetString();
            token.ShouldNotBeNull();
            channel.Calls.ShouldBe(0);
            var request = new { body.system, body.kind, body.targetType, body.targetId, body.parameters, previewToken = token, commandKey = Guid.NewGuid() };
            var response = await client.PostAsJsonAsync("/api/v1/actions", request, ct);
            response.StatusCode.ShouldBe(HttpStatusCode.Accepted);
            var id = (await response.ReadJsonAsync()).GetProperty("id").GetGuid();
            var repeat = await client.PostAsJsonAsync("/api/v1/actions", request, ct);
            (await repeat.ReadJsonAsync()).GetProperty("id").GetGuid().ShouldBe(id);
            (await other.GetAsync($"/api/v1/actions/{id:D}", ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
            var db = scope.ServiceProvider.GetRequiredService<IntegrationDbContext>();
            var action = await db.VendorActions.AsNoTracking().SingleAsync(a => a.Id == id, ct);
            action.Parameters.ShouldNotContain("Synthetic note");
            channel.Calls.ShouldBe(0);
            var runner = host.Services.GetRequiredService<VendorActionRunner>();
            (await runner.RunOneAsync(action.OutboundOperationId, ct)).ShouldBeTrue();
            (await db.VendorActions.AsNoTracking().SingleAsync(a => a.Id == id, ct)).Status.ShouldBe(VendorActionStatus.Succeeded);
            channel.Calls.ShouldBe(1);
            (await (await client.PostAsync(path + "start", null, ct)).ReadJsonAsync()).GetProperty("error").GetString().ShouldBe("already");
        }
        finally { ring.Delete(recursive: true); }
    }

    private sealed class SyntheticChannel(TimeReviews reviews, TimeProvider clock) : ITimeReviewChannel
    {
        public string State { get; } = Guid.NewGuid().ToString("N");
        public int Calls { get; private set; }
        private TimeWork? entry;

        public Task<TimeReply> AskAsync(TimeRequest request, CancellationToken ct)
        {
            if (request.Step == TimeStep.Start)
            {
                entry = request.Work;
                return Task.FromResult(new TimeReply(Login: "https://example.invalid/?state=" + State));
            }
            if (request.Step == TimeStep.Callback) return Task.FromResult(new TimeReply(EntryId: entry!.Id));
            if (request.Step == TimeStep.Prepare)
            {
                var id = reviews.Add(new(request.Owner, request.Work!, clock.GetUtcNow().AddMinutes(5), _ =>
                {
                    Calls++;
                    return Task.FromResult(VendorActionResult.Succeeded("VND_POWER_DONE", "Synthetic", "73"));
                }));
                return Task.FromResult(new TimeReply(ReviewId: id, Preview: "Synthetic preview"));
            }
            return Task.FromResult(request.Step == TimeStep.Review && reviews.Matches(request.ReviewId, request.Owner, request.Work!)
                ? new TimeReply(ReviewId: request.ReviewId) : TimeReply.Expired);
        }
    }

    [Fact]
    public async Task Time_is_off_by_default_and_preparation_reads_only_the_authors_saved_work_and_linked_customer()
    {
        var ct = TestContext.Current.CancellationToken;
        var key = Guid.NewGuid().ToString("N");
        using var author = factory.ClientAs(CrmRoles.Technician, "go-" + key);
        using var other = factory.ClientAs(CrmRoles.Technician, "other-" + key);
        var employee = await author.UserIdAsync();
        var stranger = await other.UserIdAsync();
        var org = await SourceTaskTestSupport.Organization(factory);
        using var created = await author.PostAsJsonAsync("/api/v1/time/entries",
            TaskTimeEntryTests.Request(org, null, null) with { ClientRequestId = Guid.NewGuid() }, ct);
        created.StatusCode.ShouldBe(HttpStatusCode.Created);
        var entry = (await created.Content.ReadFromJsonAsync<JsonElement>(ct)).GetProperty("id").GetGuid();
        var kinds = await author.GetFromJsonAsync<JsonElement>("/api/v1/actions/kinds?system=poweroffice", ct);
        kinds.GetArrayLength().ShouldBe(0);
        using var refused = await author.PostAsync($"/api/v1/time/poweroffice/{entry:D}/start", null, ct);
        (refused.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.Forbidden).ShouldBeTrue();

        await using var scope = factory.Services.CreateAsyncScope();
        var work = scope.ServiceProvider.GetRequiredService<PowerOfficeWork>();
        (await work.ReadAsync(entry, employee, ct)).ShouldBeNull();
        var number = Random.Shared.NextInt64(100000000, 900000000);
        var links = scope.ServiceProvider.GetRequiredService<ExternalLinkService>();
        (await links.LinkAsync(EntityTypes.Organization, org, "poweroffice", "Customer", number.ToString(CultureInfo.InvariantCulture),
            LinkMethod.Manual, null, ct)).IsSuccess.ShouldBeTrue();
        (await work.ReadAsync(entry, stranger, ct)).ShouldBeNull();
        var actual = await work.ReadAsync(entry, employee, ct);
        actual.ShouldNotBeNull();
        actual.Customer.ShouldBe(number);
        actual.Hours.ShouldBe(1.25m);
        actual.UserId.ShouldBe(employee);

        var services = scope.ServiceProvider;
        var sessions = services.GetRequiredService<ISessionDirectory>();
        var session = await sessions.StartAsync(employee, DateTimeOffset.UtcNow, null, ct);
        var reviews = services.GetRequiredService<TimeReviews>();
        var handler = services.GetServices<IVendorActionHandler>().OfType<PowerOfficeTimeAction>().Single();
        var calls = 0;
        VendorActionContext Review(TimeWork row, bool dryRun = false)
        {
            var reviewId = reviews.Add(new(new(employee, session), row, DateTimeOffset.UtcNow.AddMinutes(2), _ =>
            {
                calls++;
                return Task.FromResult(VendorActionResult.Succeeded("VND_POWER_DONE", "Synthetic"));
            }));
            var parameters = JsonSerializer.SerializeToElement(new { reviewId, dryRun });
            var command = new VendorAction
            {
                System = handler.System, Kind = handler.Kind, TargetType = handler.TargetType, TargetId = entry.ToString("D"),
                RequestedBy = employee, TargetName = "Synthetic", Parameters = parameters.GetRawText(), Fingerprint = "test",
            };
            return new(command, parameters, dryRun);
        }

        (await handler.ExecuteAsync(Review(actual with { Hours = 8 }), ct)).Status.ShouldBe(VendorActionStatus.Rejected);
        (await handler.ExecuteAsync(Review(actual, true), ct)).Status.ShouldBe(VendorActionStatus.Simulated);
        calls.ShouldBe(0);
        var approved = Review(actual);
        (await handler.ExecuteAsync(approved, ct)).Status.ShouldBe(VendorActionStatus.Succeeded);
        (await handler.ExecuteAsync(approved, ct)).Status.ShouldBe(VendorActionStatus.Rejected);
        var ended = Review(actual);
        await sessions.EndAsync(session, "logout", DateTimeOffset.UtcNow, ct);
        (await handler.ExecuteAsync(ended, ct)).Status.ShouldBe(VendorActionStatus.Rejected);
        calls.ShouldBe(1);
    }
}
