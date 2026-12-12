using System.Net;
using System.Net.Http.Json;
using Crm.Authorization;

namespace Crm.IntegrationTests;

public sealed class AssistantApiTests(CrmWebFactory factory)
{
    [Fact]
    public async Task Provider_access_requires_service_read_consent_and_enabled_worker()
    {
        const string root = "/api/v1/assistant/";
        var ct = TestContext.Current.CancellationToken;
        using var anon = factory.AnonymousClient();
        (await anon.GetAsync(root + "providers", ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        using var unknown = factory.ClientAs("Crm.Unknown", "assistant-" + Guid.NewGuid().ToString("N"));
        (await unknown.GetAsync(root + "providers", ct)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        using var admin = factory.ClientAs(CrmRoles.Admin);
        using var list = await admin.GetAsync(root + "providers", ct);
        list.StatusCode.ShouldBe(HttpStatusCode.OK);
        list.Headers.CacheControl!.NoStore.ShouldBeTrue();
        (await list.Content.ReadFromJsonAsync<string[]>(ct)).ShouldBeEmpty();
        var draft = new { provider = "OpenAI", task = "reply", language = "en", text = "Synthetic", confirmed = false };
        (await admin.PostAsJsonAsync(root + "draft", draft, ct)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await admin.PostAsJsonAsync(root + "draft", draft with { confirmed = true }, ct)).StatusCode.ShouldBe(HttpStatusCode.ServiceUnavailable);
    }
}
