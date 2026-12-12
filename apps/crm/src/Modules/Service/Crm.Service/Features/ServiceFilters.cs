using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using Crm.Service.Domain;

namespace Crm.Service.Features;

internal static class ServiceFilters
{
    // Cursors identify a filter, but must never carry customer search text.
    public static string Scope(string value) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)));

    public static IQueryable<Ticket> SearchTickets(this IQueryable<Ticket> tickets, string? search)
    {
        if (string.IsNullOrWhiteSpace(search)) return tickets;
        var term = search.Trim();
        var digits = term.StartsWith('#') ? term[1..] : term;
        return long.TryParse(digits, NumberStyles.None, CultureInfo.InvariantCulture, out var number)
            ? tickets.Where(t => t.ExternalId == number)
            : tickets.Where(t => t.Title.Contains(term) || (t.EndUserName != null && t.EndUserName.Contains(term)) ||
                (t.EndUserEmail != null && t.EndUserEmail.Contains(term)));
    }
}
