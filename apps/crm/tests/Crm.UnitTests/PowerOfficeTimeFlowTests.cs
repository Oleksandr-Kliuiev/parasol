using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using Crm.Integrations.Core.Actions;
using Crm.Integrations.PowerOffice.Time;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Options;

namespace Crm.UnitTests;

public sealed class PowerOfficeTimeFlowTests
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;
    private static readonly TimeOwner Employee = new(Guid.NewGuid(), Guid.NewGuid());
    private static readonly TimeWork Work = new(Guid.NewGuid(), Employee.UserId, Guid.NewGuid(), 501, new DateOnly(2026, 12, 12),
        0.75m, true, "tester@example.invalid", "one");
    private static readonly TimeInput Input = new(12, "Invoice text", "Private note", null);

    [Fact]
    public async Task Separate_login_binds_the_preview_to_employee_session_and_work_then_only_the_runner_can_commit_once()
    {
        var (flow, reviews, provider, _) = Create();
        var state = await StartAsync(flow, provider);
        var callback = new TimeRequest(TimeStep.Callback, Employee, State: state, Code: Guid.NewGuid().ToString());
        (await flow.HandleAsync(callback with { Owner = new(Employee.UserId, Guid.NewGuid()) }, Ct)).Error.ShouldBe("expired");
        (await flow.HandleAsync(callback, Ct)).EntryId.ShouldBe(Work.Id);
        (await flow.HandleAsync(callback, Ct)).Error.ShouldBe("expired");
        (await flow.HandleAsync(new(TimeStep.Choices, Employee, Work), Ct)).Activities!.Single().Id.ShouldBe(12);
        (await flow.HandleAsync(new(TimeStep.Prepare, Employee, Work, Input: Input with { ActivityId = 99 }), Ct)).Error.ShouldBe("invalid");
        var answer = await flow.HandleAsync(new(TimeStep.Prepare, Employee, Work, Input: Input), Ct);
        answer.Preview.ShouldBe(Stub.Preview);
        answer.ReviewId.ShouldNotBeNull();
        answer.ToString().ShouldNotContain(provider.Confirmation);
        provider.Calls.Count.ShouldBe(1);
        var args = provider.Calls.Single();
        args.ContainsKey("confirmationToken").ShouldBeFalse();
        args["date"]!.ToString().ShouldBe("2026-12-12");
        args["hours"]!.GetValue<decimal>().ShouldBe(0.75m);
        args["customerAccountId"]!.GetValue<int>().ShouldBe(501);
        args["comment"]!.ToString().ShouldBe("Invoice text");
        args["internalComment"]!.ToString().ShouldBe("Private note");
        reviews.Matches(answer.ReviewId, Employee, Work with { Hours = 2 }).ShouldBeFalse();
        reviews.Matches(answer.ReviewId, Employee with { SessionId = Guid.NewGuid() }, Work).ShouldBeFalse();
        reviews.Matches(answer.ReviewId, Employee, Work).ShouldBeTrue();
        var review = reviews.Take(answer.ReviewId.Value);
        review.ShouldNotBeNull();
        reviews.Take(answer.ReviewId.Value).ShouldBeNull();
        (await review.CommitAsync(Ct)).Status.ShouldBe(VendorActionStatus.Succeeded);
        provider.Calls.Count.ShouldBe(2);
        args.Add("confirmationToken", provider.Confirmation);
        JsonNode.DeepEquals(args, provider.Calls[1]).ShouldBeTrue();
    }

    [Fact]
    public async Task An_oauth_return_is_one_use_and_requires_the_initiating_crm_session()
    {
        var (flow, _, _, _) = Create();
        var answer = await flow.HandleAsync(new(TimeStep.Start, Employee, Work), Ct);
        using var returns = new TimeReturns();
        returns.Begin(Employee, answer.Login!);
        var state = QueryHelpers.ParseQuery(new Uri(answer.Login!).Query)["state"].ToString();
        var code = Guid.NewGuid().ToString();
        returns.Receive("unissued", code).ShouldBeNull();
        var ticket = returns.Receive(state, code);
        ticket.ShouldNotBeNull();
        returns.Receive(state, code).ShouldBeNull();
        returns.Take(Employee with { SessionId = Guid.NewGuid() }, ticket.Value).ShouldBeNull();
        returns.Take(Employee, ticket.Value)!.Code.ShouldBe(code);
        returns.Take(Employee, ticket.Value).ShouldBeNull();
    }

    [Fact]
    public async Task An_expired_or_cancelled_review_has_no_send_capability()
    {
        foreach (var cancel in new[] { true, false })
        {
            var (flow, reviews, provider, clock) = Create();
            var state = await StartAsync(flow, provider);
            await flow.HandleAsync(new(TimeStep.Callback, Employee, State: state, Code: Guid.NewGuid().ToString()), Ct);
            var answer = await flow.HandleAsync(new(TimeStep.Prepare, Employee, Work, Input: Input), Ct);
            answer.ReviewId.ShouldNotBeNull();
            if (cancel) await flow.HandleAsync(new(TimeStep.Cancel, Employee, Work), Ct);
            else clock.Now = clock.Now.AddMinutes(6);
            reviews.Take(answer.ReviewId.Value).ShouldBeNull();
            provider.Calls.Count.ShouldBe(1);
        }
    }

    [Fact]
    public async Task A_private_worker_channel_can_start_and_cancel_a_review_without_a_network_listener()
    {
        var (flow, _, provider, _) = Create();
        using var listener = new TimeReviewListener(provider.Settings, flow);
        await listener.StartAsync(Ct);
        try
        {
            var channel = new TimeReviewChannel(provider.Settings);
            var result = await channel.AskAsync(new(TimeStep.Start, Employee, Work), Ct);
            result.Login.ShouldNotBeNull();
            result.Login.ShouldStartWith("https://pogo-mcp-prod.oauth.connect.visma.com/connect/authorize?");
            (await channel.AskAsync(new(TimeStep.Cancel, Employee, Work), Ct)).Error.ShouldBeNull();
            provider.Calls.ShouldBeEmpty();
        }
        finally { await listener.StopAsync(Ct); }
    }

    [Fact]
    public async Task Event_stream_ignores_notifications_and_wrong_ids_and_requires_a_final_result()
    {
        const string stream = "data: {\"jsonrpc\":\"2.0\",\"method\":\"notifications/progress\"}\n\n"
            + "data: {\"jsonrpc\":\"2.0\",\"id\":\"other\",\"result\":{}}\n\n"
            + "data: {\"jsonrpc\":\"2.0\",\"id\":\"request\",\r\ndata: \"result\":{\"ok\":true}}\r\n\r\n";
        using var bytes = new MemoryStream(Encoding.UTF8.GetBytes(stream));
        (await GoMcp.ReadResponseAsync(bytes, "text/event-stream", "request", Ct))["ok"]!.GetValue<bool>().ShouldBeTrue();
        bytes.Position = 0;
        await Should.ThrowAsync<InvalidDataException>(() => GoMcp.ReadResponseAsync(bytes, "text/event-stream", "missing", Ct));
    }

    [Fact]
    public void No_implicit_comment_no_unverified_project_and_no_success_from_an_ambiguous_answer()
    {
        TimeChoice[] options = [new(12, "Work", false, false, false)];
        GoTimeData.Arguments("company", Work, Input with { ProjectId = 55 }, options, []).ShouldBeNull();
        var args = GoTimeData.Arguments("company", Work, new(12, null, null, null), options, []);
        args.ShouldNotBeNull();
        args.ContainsKey("comment").ShouldBeFalse();
        args.ContainsKey("internalComment").ShouldBeFalse();
        GoTimeData.Outcome(new JsonObject()).Status.ShouldBe(VendorActionStatus.Uncertain);
        GoTimeData.Outcome(new JsonObject { ["id"] = 42, ["success"] = false }).Status.ShouldBe(VendorActionStatus.Uncertain);
        GoTimeData.Matches(JsonNode.Parse("""{"employee":{"employeeAccountId":12},"user":{"email":"other@example.invalid"}}""")!.AsObject(),
            "company", Work.Email).ShouldBeFalse();
        Should.Throw<InvalidDataException>(() => GoTimeData.Preview(new JsonObject { ["preview"] = "Missing confirmation" }));
        Should.Throw<InvalidDataException>(() => GoTimeData.Preview(new JsonObject { ["confirmationToken"] = Guid.NewGuid().ToString(), ["success"] = true }));
    }

    private static async Task<string> StartAsync(TimeFlow flow, Stub provider)
    {
        var login = await flow.HandleAsync(new(TimeStep.Start, Employee, Work), Ct);
        var uri = new Uri(login.Login!);
        uri.Host.ShouldBe("pogo-mcp-prod.oauth.connect.visma.com");
        var args = QueryHelpers.ParseQuery(uri.Query);
        args["code_challenge_method"].ToString().ShouldBe("S256");
        args["scope"].ToString().ShouldBe("goassistant-mcp-prod:mcp");
        args.ContainsKey("client_secret").ShouldBeFalse();
        provider.Challenge = args["code_challenge"].ToString();
        return args["state"].ToString();
    }

    private static (TimeFlow Flow, TimeReviews Reviews, Stub Provider, Clock Clock) Create()
    {
        var clock = new Clock();
        var reviews = new TimeReviews(clock);
        var provider = new Stub();
        return (new(provider.Settings, provider, clock, reviews), reviews, provider, clock);
    }

    private sealed class Clock : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = DateTimeOffset.UtcNow;
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class Stub : HttpMessageHandler, IHttpClientFactory
    {
        public string? Challenge { get; set; }
        public string Confirmation { get; } = Guid.NewGuid().ToString();
        public const string Preview = "Customer 501 · Ordinary · 0.75 h · NOK 750/h";
        public List<JsonObject> Calls { get; } = [];
        public IOptions<TimeMcpOptions> Settings { get; } = Options.Create(new TimeMcpOptions
        {
            Enabled = true, CompanyId = "company", ClientId = "synthetic", ClientSecret = Guid.NewGuid().ToString(),
            RedirectUri = new("https://crm.example.invalid/signin-poweroffice"),
            PipePath = Path.Combine(Path.GetTempPath(), "pt-" + Guid.NewGuid().ToString("N")[..12]),
        });

        public HttpClient CreateClient(string name) => new(this, disposeHandler: false);
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var body = await request.Content!.ReadAsStringAsync(ct);
            if (request.RequestUri!.AbsolutePath == "/connect/token")
            {
                var args = QueryHelpers.ParseQuery(body);
                var check = WebEncoders.Base64UrlEncode(SHA256.HashData(Encoding.ASCII.GetBytes(args["code_verifier"].ToString())));
                check.ShouldBe(Challenge);
                return Reply(new { access_token = Guid.NewGuid().ToString(), token_type = "Bearer", expires_in = 3600 });
            }
            request.RequestUri.AbsoluteUri.ShouldBe(GoMcp.Resource);
            var rpc = JsonNode.Parse(body)!;
            if (rpc["method"]?.ToString() == "notifications/initialized") return new(HttpStatusCode.Accepted);
            object result = rpc["method"]?.ToString() == "initialize" ? new { protocolVersion = "2025-06-18" }
                : new { structuredContent = Tool(rpc["params"]!) };
            return Reply(new { jsonrpc = "2.0", id = rpc["id"]!.ToString(), result });
        }

        private object Tool(JsonNode call)
        {
            var args = call["arguments"]!.AsObject();
            args["clientId"]!.ToString().ShouldBe("company");
            switch (call["name"]!.ToString())
            {
                case "me_overview": return new { user = new { email = Work.Email }, employee = new { employeeAccountId = 50 }, client = new { id = "company" } };
                case "time_activities_list": return new { activities = new[] { 12, 99 }.Select(id => new
                {
                    id, name = "Synthetic", requiresAbsenceRequest = id == 99, requiresProject = false, requiresExternalComment = false, requiresInternalComment = false,
                }) };
                case "time_entries_create":
                    Calls.Add(args);
                    return args.ContainsKey("confirmationToken") ? new { timeEntryId = 73 } : new { confirmationToken = Confirmation, preview = Preview };
                default: throw new InvalidOperationException();
            }
        }

        private static HttpResponseMessage Reply(object body) => new(HttpStatusCode.OK) { Content = JsonContent.Create(body) };
    }
}
