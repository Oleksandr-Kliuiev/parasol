using Crm.Authorization;
using Crm.Infrastructure.Http;
using Crm.SharedKernel.Application;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using System.Threading.RateLimiting;

namespace Crm.Integrations.Core;

using Assistant;

public static class DraftEndpoints
{
    public static IServiceCollection AddAssistantWorker(this IServiceCollection services)
    {
        services.AddHttpClient(DraftProvider.Client, client =>
        {
            client.Timeout = TimeSpan.FromSeconds(38);
            client.MaxResponseContentBufferSize = 256 * 1024;
        }).RemoveAllLoggers().ConfigurePrimaryHttpMessageHandler(() =>
            new SocketsHttpHandler { AllowAutoRedirect = false, UseCookies = false });
        services.AddSingleton<DraftProvider>();
        services.AddHostedService<DraftListener>();
        return services;
    }

    public static IServiceCollection AddAssistantWeb(this IServiceCollection services)
    {
        services.AddScoped<IDraftChannel, DraftChannel>();
        services.AddRateLimiter(options => options.AddPolicy("assistant-drafts", (HttpContext context) =>
            RateLimitPartition.GetFixedWindowLimiter(context.RequestServices.GetRequiredService<ICurrentUser>().UserId ?? Guid.Empty,
                _ => new FixedWindowRateLimiterOptions { PermitLimit = 6, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 })));
        return services;
    }

    public static void MapAssistant(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/v1/assistant/providers", async (IDraftChannel channel, CancellationToken ct) =>
            Results.Ok((await channel.ExchangeAsync(null, ct)).Providers ?? []))
            .RequirePermission(Permissions.ServiceRead);

        app.MapPost("/api/v1/assistant/draft", async (DraftRequest input, ICurrentUser user, IDraftChannel channel, CancellationToken ct) =>
        {
            if (!input.Valid || user.UserId is null) return Results.BadRequest();
            var result = await channel.ExchangeAsync(input, ct);
            return result.Text is null ? Results.StatusCode(StatusCodes.Status503ServiceUnavailable) : Results.Ok(new { result.Text });
        }).Validate<DraftRequest>().RequirePermission(Permissions.ServiceRead).RequireRateLimiting("assistant-drafts");
    }
}
