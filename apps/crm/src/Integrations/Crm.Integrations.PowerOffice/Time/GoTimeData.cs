using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using Crm.Integrations.Core.Actions;

namespace Crm.Integrations.PowerOffice.Time;

internal static class GoTimeData
{
    private static long Id(JsonNode? value) => long.TryParse(value?.ToString(), NumberStyles.None, CultureInfo.InvariantCulture, out var id) ? id : 0;
    private static bool Required(JsonNode item, string key) => item[key]?.GetValue<bool>() ?? throw new InvalidDataException();
    private static JsonArray Rows(JsonObject data, string name) => (data[name] ?? data["items"]) as JsonArray ?? throw new InvalidDataException();

    public static bool Matches(JsonObject me, string company, string email)
    {
        var client = me["client"]?["id"] ?? me["client"]?["clientId"] ?? me["clientId"];
        return (client == null || string.Equals(client.ToString(), company, StringComparison.OrdinalIgnoreCase))
            && Id(me["employee"]?["employeeAccountId"]) > 0
            && !string.IsNullOrWhiteSpace(email)
            && string.Equals(me["user"]?["email"]?.GetValue<string>()?.Trim(), email.Trim(), StringComparison.OrdinalIgnoreCase);
    }

    public static TimeChoice[] Activities(JsonObject result) => Rows(result, "activities").OfType<JsonObject>()
        .Where(a => !Required(a, "requiresAbsenceRequest"))
        .Select(a => new TimeChoice(Id(a["id"] ?? a["activityId"]), a["name"]?.GetValue<string>() ?? "",
            Required(a, "requiresExternalComment"), Required(a, "requiresInternalComment"), Required(a, "requiresProject")))
        .Where(a => a.Id > 0 && !string.IsNullOrWhiteSpace(a.Name)).ToArray();

    public static TimeProject[] Projects(JsonObject result, long customer) => Rows(result, "projects").OfType<JsonObject>()
        .Where(p => Id(p["customerId"] ?? p["customerAccountId"] ?? p["customer"]?["id"]) == customer
            && p["isArchived"]?.GetValue<bool>() != true && p["isActive"]?.GetValue<bool>() != false)
        .Select(p => new TimeProject(Id(p["id"] ?? p["projectId"]), p["name"]?.GetValue<string>() ?? ""))
        .Where(p => p.Id > 0 && !string.IsNullOrWhiteSpace(p.Name)).ToArray();

    public static JsonObject? Arguments(string company, TimeWork work, TimeInput input, TimeChoice[] activities, TimeProject[] projects)
    {
        var activity = activities.SingleOrDefault(a => a.Id == input.ActivityId);
        if (activity == null || (activity.RequiresProject && input.ProjectId == null)
            || (input.ProjectId.HasValue && !projects.Any(p => p.Id == input.ProjectId))
            || (activity.RequiresExternalComment && string.IsNullOrWhiteSpace(input.Comment))
            || (activity.RequiresInternalComment && string.IsNullOrWhiteSpace(input.InternalComment))) return null;
        var args = new JsonObject
        {
            ["clientId"] = company, ["activityId"] = activity.Id, ["date"] = work.Date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            ["hours"] = work.Hours, ["customerAccountId"] = work.Customer,
        };
        if (input.ProjectId is { } project) args["projectId"] = project;
        if (!string.IsNullOrWhiteSpace(input.Comment)) args["comment"] = input.Comment;
        if (!string.IsNullOrWhiteSpace(input.InternalComment)) args["internalComment"] = input.InternalComment;
        return args;
    }

    public static (string Text, string Confirmation) Preview(JsonObject result)
    {
        if (result["confirmationToken"]?.GetValue<string>() is not { Length: > 0 } confirmation) throw new InvalidDataException();
        var shown = result.DeepClone().AsObject();
        shown.Remove("confirmationToken");
        if (shown["error"] != null || shown["success"]?.GetValue<bool>() == false ||
            !shown.Any(p => p.Key is "preview" or "message" or "summary" && (p.Value is JsonObject { Count: > 0 }
                || p.Value is JsonValue detail && detail.TryGetValue<string>(out var textValue) && !string.IsNullOrWhiteSpace(textValue))))
            throw new InvalidDataException();
        var text = shown.Count == 1 && shown.First().Value is JsonValue value && value.TryGetValue<string>(out var message)
            ? message : shown.ToJsonString(new JsonSerializerOptions { WriteIndented = true, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping });
        if (string.IsNullOrWhiteSpace(text) || text.Length > 32000 || text.Contains(confirmation, StringComparison.Ordinal))
            throw new InvalidDataException();
        return (text, confirmation);
    }

    public static VendorActionResult Outcome(JsonObject response)
    {
        var id = Id(response["timeEntryId"] ?? response["entryId"] ?? response["id"] ?? response["timeEntry"]?["id"]);
        if (id > 0 && response["confirmationToken"] == null && response["error"] == null && response["success"]?.GetValue<bool>() != false)
            return VendorActionResult.Succeeded("VND_POWER_DONE", "Hours registered in PowerOffice.", id.ToString(CultureInfo.InvariantCulture));
        return VendorActionResult.Uncertain("VND_NO_ANSWER", "Check the entry in PowerOffice before doing anything else.");
    }
}
