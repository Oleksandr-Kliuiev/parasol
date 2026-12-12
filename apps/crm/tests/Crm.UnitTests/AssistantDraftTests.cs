using System.Net;
using System.Text.Json;
using Crm.Integrations.Core.Assistant;
using Microsoft.Extensions.Configuration;

namespace Crm.UnitTests;

public sealed class AssistantDraftTests
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;
    private static DraftRequest Question(string provider) => new(provider, "reply", "nb", "Synthetic text", true);
    private static DraftProvider Create(Gateway gateway, bool enabled = true)
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Integrations:Assistant:Enabled"] = enabled.ToString(),
            ["Integrations:Assistant:OpenAI:ApiKey"] = Guid.NewGuid().ToString(),
            ["Integrations:Assistant:OpenAI:Model"] = "synthetic-test",
            ["Integrations:Assistant:Anthropic:ApiKey"] = Guid.NewGuid().ToString(),
            ["Integrations:Assistant:Anthropic:Model"] = "synthetic-test",
        }).Build();
        return new(config, gateway);
    }

    [Theory]
    [InlineData("OpenAI")]
    [InlineData("Anthropic")]
    public async Task Only_an_explicit_draft_goes_to_the_chosen_provider(string provider)
    {
        using var gateway = new Gateway(provider);
        var client = Create(gateway);
        (await client.AskAsync(null, Ct)).Providers.ShouldBe(new[] { "OpenAI", "Anthropic" });
        gateway.Calls.ShouldBe(0);
        var request = Question(provider);
        foreach (var invalid in new[] { request with { Confirmed = false }, request with { Text = "  " },
            request with { Text = new string('x', 6001) }, request with { Task = "send" }, request with { Language = "invalid" },
            request with { Provider = "unconfigured" } })
            (await client.AskAsync(invalid, Ct)).Text.ShouldBeNull();
        (await Create(gateway, false).AskAsync(request, Ct)).Text.ShouldBeNull();
        gateway.Calls.ShouldBe(0);
        (await client.AskAsync(request, Ct)).Text.ShouldBe("Example");
        gateway.Calls.ShouldBe(1);
        gateway.Truncated = true;
        (await client.AskAsync(request, Ct)).Text.ShouldBeNull();
        gateway.Calls.ShouldBe(2);
    }

    [Fact]
    public async Task Channel_preserves_multiline_text_and_rejects_oversize_messages()
    {
        await using var stream = new MemoryStream();
        var message = new DraftCall(Question("OpenAI") with { Text = "Ø\nÅ" });
        await DraftChannel.SendAsync(stream, message, Ct);
        stream.Position = 0;
        (await DraftChannel.ReadAsync<DraftCall>(stream, Ct)).ShouldBe(message);
        await using var oversized = new MemoryStream([0, 1, 0, 1]);
        await Should.ThrowAsync<IOException>(() => DraftChannel.ReadAsync<DraftCall>(oversized, Ct));
    }

    private sealed class Gateway(string provider) : HttpMessageHandler, IHttpClientFactory
    {
        public int Calls { get; private set; }
        public bool Truncated { get; set; }
        public HttpClient CreateClient(string name) => new(this, disposeHandler: false);
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Calls++;
            using var body = JsonDocument.Parse(await request.Content!.ReadAsStringAsync(ct));
            var data = body.RootElement;
            data.GetProperty("model").GetString().ShouldBe("synthetic-test");
            string reply;
            if (provider == "OpenAI")
            {
                request.RequestUri!.AbsoluteUri.ShouldBe("https://api.openai.com/v1/responses");
                request.Headers.Authorization!.Scheme.ShouldBe("Bearer");
                data.GetProperty("store").GetBoolean().ShouldBeFalse();
                data.GetProperty("input").GetString().ShouldBe("Synthetic text");
                reply = Truncated ? """{"status":"incomplete"}""" :
                    """{"status":"completed","output":[{"type":"message","role":"assistant","content":[{"type":"output_text","text":"Example"}]}]}""";
            }
            else
            {
                request.RequestUri!.AbsoluteUri.ShouldBe("https://api.anthropic.com/v1/messages");
                request.Headers.Contains("x-api-key").ShouldBeTrue();
                data.GetProperty("messages")[0].GetProperty("content").GetString().ShouldBe("Synthetic text");
                reply = Truncated ? """{"stop_reason":"max_tokens"}""" :
                    """{"stop_reason":"end_turn","content":[{"type":"text","text":"Example"}]}""";
            }
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(reply) };
        }
    }
}
