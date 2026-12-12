using System.Data;
using System.Globalization;
using Crm.Customers.Contracts;
using Crm.Service.Contracts;
using Crm.Service.Domain;
using Crm.Service.Persistence;
using Crm.SharedKernel.Application;
using Crm.SharedKernel.Results;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace Crm.Service.Features;

internal sealed class TicketWorkApi(DbContextOptions<ServiceDbContext> options,
    IOrganizationWorkLease customers, ITicketOwnershipApi owners) : ITicketWorkApi
{
    private static Error Unavailable => Error.NotFound("SRV_WORK_TICKET_UNAVAILABLE", "The saved ticket is unavailable for this customer.");

    public Task<Result<TicketWorkRef>> GetAsync(Guid organizationId, Guid ticketId, CancellationToken cancellationToken) =>
        WithCurrentAsync<TicketWorkRef>(organizationId, ticketId, (ticket, _) => Task.FromResult<Result<TicketWorkRef>>(ticket), cancellationToken);

    public Task<Result<T>> WithCurrentAsync<T>(Guid organizationId, Guid ticketId,
        Func<TicketWorkRef, CancellationToken, Task<Result<T>>> action, CancellationToken cancellationToken) =>
        customers.WithUsableAsync(organizationId, (_, ct) => owners.WithCurrentAsync<T>(organizationId, async (binding, ownerCt) =>
        {
            if (binding is null) return Unavailable;
            await using var db = CreateReadContext();
            await using var lease = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ownerCt);
            var ticket = await Eligible(db, binding).SingleOrDefaultAsync(row => row.Id == ticketId, ownerCt);
            if (ticket is null) return Unavailable;
            var result = await action(ToRef(ticket), ownerCt);
            await lease.CommitAsync(ownerCt);
            return result;
        }, ct), cancellationToken);

    public Task<Result<PagedResult<TicketWorkRef>>> ListAsync(Guid organizationId, int? limit, string? cursor, CancellationToken cancellationToken, string? search = null) =>
        customers.WithUsableAsync(organizationId, (_, ct) => owners.WithCurrentAsync<PagedResult<TicketWorkRef>>(organizationId, async (binding, ownerCt) =>
        {
            var after = KeysetCursor.Decode(cursor);
            var scope = binding is null ? null : ServiceFilters.Scope(
                $"{organizationId:N}:{binding.LinkId:N}:{binding.CustomerId.ToString(CultureInfo.InvariantCulture)}:{search?.Trim()}");
            var created = default(DateTimeOffset);
            if (cursor is not null && (after is null || scope is null || (after.SortKey != scope + "0" && after.SortKey != scope + "1") ||
                !DateTimeOffset.TryParseExact(after.Then, "O", CultureInfo.InvariantCulture, DateTimeStyles.None, out created)))
                return Error.Validation("SRV_WORK_CURSOR_INVALID", "The saved-ticket page does not belong to this customer.");
            if (binding is null) return new PagedResult<TicketWorkRef>([], null, 0);
            await using var db = CreateReadContext();
            await using var lease = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ownerCt);
            var query = Eligible(db, binding).SearchTickets(search);
            var total = await query.CountAsync(ownerCt);
            if (after is not null)
            {
                var rank = after.SortKey == scope + "0" ? 0 : 1;
                query = query.Where(row => (row.IsOpen ? 0 : 1) > rank ||
                    ((row.IsOpen ? 0 : 1) == rank && (row.CreatedAtSource < created ||
                        (row.CreatedAtSource == created && row.Id.CompareTo(after.Id) < 0))));
            }
            var take = KeysetCursor.ClampLimit(limit);
            var page = await query.OrderBy(row => row.IsOpen ? 0 : 1).ThenByDescending(row => row.CreatedAtSource)
                .ThenByDescending(row => row.Id).Take(take + 1).ToListAsync(ownerCt);
            var rows = page.Take(take).Select(ToRef).ToList();
            var next = page.Count > take ? new KeysetCursor(scope + (page[take - 1].IsOpen ? "0" : "1"), rows[^1].Id,
                page[take - 1].CreatedAtSource.ToString("O", CultureInfo.InvariantCulture)).Encode() : null;
            await lease.CommitAsync(ownerCt);
            return new PagedResult<TicketWorkRef>(rows, next, total);
        }, ct), cancellationToken);

    private ServiceDbContext CreateReadContext() => new(new DbContextOptionsBuilder<ServiceDbContext>(options)
        .UseSqlServer(sql => sql.ExecutionStrategy(dependencies => new NonRetryingExecutionStrategy(dependencies))).Options);

    private static IQueryable<Ticket> Eligible(ServiceDbContext db, TicketOwnerBinding binding) => db.Tickets.AsNoTracking()
        .Where(row => row.OrganizationId == binding.OrganizationId && EF.Functions.Collate(row.System, "Latin1_General_100_BIN2") == "atera" &&
            row.ExternalId > 0 && row.OwnerCustomerId == binding.CustomerId && row.OwnerLinkId == binding.LinkId && row.ImportedAt != null);

    private static TicketWorkRef ToRef(Ticket ticket) => new(ticket.Id, ticket.OrganizationId, ticket.ExternalId, ticket.Title, ticket.Status, ticket.ImportedAt!.Value);
}
