using System.Globalization;
using Crm.Contracts.Contracts;
using Crm.Service.Features;
using Crm.SharedKernel.Time;

namespace Crm.UnitTests;

public class SlaMeasurementTests
{
    private static readonly Guid Customer = Guid.NewGuid();
    private static readonly SlaPriorityTarget Target = new(30, 240);
    private static readonly SlaTargets Policy = new(Customer, Guid.NewGuid(), "A", "Office", SupportHours.Business8x5, Target, Target, Target, Target);
    private static DateTimeOffset Stamp(string value) => DateTimeOffset.Parse(value, CultureInfo.InvariantCulture);

    [Theory]
    [InlineData("2026-12-11T07:00Z", "2026-12-11T07:45Z")]
    [InlineData("2026-12-11T08:00+01:00", "2026-12-11T08:45+01:00")]
    [InlineData("2026-06-09T06:00Z", "2026-06-09T06:45Z")]
    [InlineData("2026-06-09T08:00+02:00", "2026-06-09T08:45+02:00")]
    [InlineData("2026-03-27T15:45+01:00", "2026-03-30T08:30+02:00")]
    [InlineData("2026-10-23T15:45+02:00", "2026-10-26T08:30+01:00")]
    public void Oslo_working_minutes_are_independent_of_storage_offset(string start, string end)
    {
        var row = SlaReportService.Measure(Customer, "Test", [new(Guid.NewGuid(), Customer, "High", Stamp(start), Stamp(end), Stamp(end), false)], Policy, Stamp(end));
        row.Breaches.Single().ResponseMinutes.ShouldBe(45);
        row.ResponseMetPct.ShouldBe(0m);
        row.MedianResponseMinutes.ShouldBe(45m);
        row.ResolutionMetPct.ShouldBe(100m);
    }

    [Fact]
    public void Midnight_boundaries_and_elapsed_time_follow_offset_changes()
    {
        BusinessTime.StartOfDay(new DateOnly(2026, 3, 1)).ShouldBe(Stamp("2026-02-28T23:00Z"));
        BusinessTime.StartOfDay(new DateOnly(2026, 4, 1)).ShouldBe(Stamp("2026-03-31T22:00Z"));
        BusinessTime.MinutesBetween(Stamp("2026-03-29T01:30+01:00"), Stamp("2026-03-29T03:30+02:00"), SupportWindow.Around).ShouldBe(60);
    }

    [Fact]
    public void A_closed_ticket_without_a_resolution_timestamp_is_not_an_open_overdue_ticket()
    {
        var at = Stamp("2026-12-11T09:00Z");
        var row = SlaReportService.Measure(Customer, "Test", [
            new(Guid.NewGuid(), Customer, "Høg", at, at.AddMinutes(45), null, false)], Policy, at.AddHours(6));
        row.OpenOverdue.ShouldBe(0);
        row.ResolutionMeasured.ShouldBe(0);
        row.Breaches.Single().StillOpen.ShouldBeFalse();
        SlaReportService.PriorityOf("Høg").ShouldBe(2);
    }

    [Fact]
    public void Median_and_unanswered_overdue_are_distinct_from_observed_breaches()
    {
        var at = Stamp("2026-12-11T09:00Z");
        var row = SlaReportService.Measure(Customer, "Test", [
            new(Guid.NewGuid(), Customer, "High", at, at.AddMinutes(10), null, true),
            new(Guid.NewGuid(), Customer, "High", at, at.AddMinutes(50), null, true),
            new(Guid.NewGuid(), Customer, "High", at, null, null, true)], Policy, at.AddHours(1));
        row.MedianResponseMinutes.ShouldBe(30m);
        row.OpenOverdue.ShouldBe(1);
        row.ResponseMeasured.ShouldBe(2);
        row.ResolutionMeasured.ShouldBe(0);
        row.BreachCount.ShouldBe(1);
    }
}
