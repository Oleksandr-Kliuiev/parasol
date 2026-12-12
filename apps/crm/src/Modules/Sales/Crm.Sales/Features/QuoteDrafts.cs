using System.Security.Cryptography;
using System.Text;
using Crm.Infrastructure.Persistence;
using Crm.Sales.Domain;
using Crm.SharedKernel.Results;
using Microsoft.EntityFrameworkCore;

namespace Crm.Sales.Features;

internal sealed partial class QuoteService
{
    // The primary key doubles as an atomic receipt, scoped to the creating employee.
    // Always resolve through GetAsync so transfers and record scope still apply.
    private Guid DraftId(Guid requestId) =>
        new(SHA256.HashData(Encoding.UTF8.GetBytes($"quote:{currentUser.UserId:N}:{requestId:N}")).AsSpan(0, 16));

    public Task<Result<QuoteDto>> FindCreatedAsync(Guid requestId, CancellationToken ct) =>
        GetAsync(DraftId(requestId), ct);

    private static Error DuplicateDraft => Error.Conflict("SAL_QUOTE_ALREADY_CREATED", "This request already created a quote. Check the receipt.");

    public async Task<Result<QuoteDto>> CreateAsync(QuoteRequest request, CancellationToken ct)
    {
        var owner = request.OwnerId ?? currentUser.UserId;
        if (OwnerNotAllowed(owner, current: null) is { } notAllowed)
        {
            return notAllowed;
        }

        Guid? draftId = request.ClientRequestId is { } key ? DraftId(key) : null;
        if (draftId is not null && await db.Quotes.AnyAsync(q => q.Id == draftId, ct))
        {
            return DuplicateDraft;
        }

        var template = await ResolveTemplateAsync(request, ct);
        var validity = template?.ValidityDays ?? Settings.QuoteValidityDays;
        var header = new QuoteHeader(
            request.OrganizationId,
            request.ContactId,
            request.OpportunityId,
            request.Title,
            owner,
            request.Language ?? template?.Language ?? "nb",
            request.ValidUntil ?? Today.AddDays(Math.Max(validity, 1)),
            request.TermMonths,
            request.IntroText ?? template?.IntroText,
            request.TermsText ?? template?.TermsText,
            request.CustomerReference);

        var created = Quote.Create(await db.NextQuoteNumberAsync(Today.Year, ct), header, Today, draftId);
        if (!created.IsSuccess)
        {
            return created.Error!;
        }

        var quote = created.Value;
        db.Quotes.Add(quote);
        var lines = await ResolveLinesAsync(request.Lines, request.OrganizationId, ct);
        if (!lines.IsSuccess)
        {
            return lines.Error!;
        }

        var replaced = quote.ReplaceLines(lines.Value);
        if (!replaced.IsSuccess)
        {
            return replaced.Error!;
        }

        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (draftId is not null && ex.IsUniqueViolation())
        {
            return DuplicateDraft;
        }

        return await ToDtoAsync(quote, ct);
    }

    public async Task<Result<QuoteDto>> UpdateAsync(Guid id, QuoteRequest request, string ifMatch, CancellationToken ct)
    {
        if (await LoadAsync(id, ct) is not { } quote)
        {
            return QuoteErrors.NotFound(id);
        }

        if (!db.ApplyIfMatch(quote, ifMatch))
        {
            return SalesErrors.InvalidETag;
        }

        // Leaving the owner out keeps it: a quote never loses its owner by omission (DEV-09).
        var owner = request.OwnerId ?? quote.OwnerId;
        if (OwnerNotAllowed(owner, quote.OwnerId) is { } notAllowed)
        {
            return notAllowed;
        }

        var header = new QuoteHeader(
            request.OrganizationId,
            request.ContactId,
            request.OpportunityId,
            request.Title,
            owner,
            request.Language ?? quote.Language,
            request.ValidUntil ?? quote.ValidUntil,
            request.TermMonths,
            request.IntroText,
            request.TermsText,
            request.CustomerReference);

        var updated = quote.Update(header, quote.IssuedOn);
        if (!updated.IsSuccess)
        {
            return updated.Error!;
        }

        if (request.Lines is not null)
        {
            // A line-only replacement must advance and check the header rowversion too.
            db.Entry(quote).Property(q => q.Title).IsModified = true;
            var lines = await ResolveLinesAsync(request.Lines, request.OrganizationId, ct);
            if (!lines.IsSuccess)
            {
                return lines.Error!;
            }

            var replaced = quote.ReplaceLines(lines.Value);
            if (!replaced.IsSuccess)
            {
                return replaced.Error!;
            }
        }

        await db.SaveChangesAsync(ct);
        return await ToDtoAsync(quote, ct);
    }
}
