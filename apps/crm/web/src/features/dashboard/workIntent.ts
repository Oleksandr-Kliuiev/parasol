import { Permissions as P } from '../../auth/CurrentUserContext';

const shortcuts = [
  [P.serviceRead, /^(my (open )?tickets|mine (åpne |opne )?(saker|billetter|billettar))$/i, '/tickets?mine=1', 'tickets'],
  [P.serviceRead, /^(critical alerts|kritiske (varsler|varsel))$/i, '/alerts?severity=critical', 'critical'],
  [P.activitiesRead, /^(my tasks|mine (oppgaver|oppgåver))$/i, '/?section=tasks#my-day-tasks', 'tasks'],
  [P.timeOwn, /^(my (time|hours|timesheet)|mine (timer|timar)|timeliste|hours (today|this week))$/i, '/time', 'hours'],
  [P.licensingRead, /^(licenses|licences|lisensar|lisenser)$/i, '/licenses', 'licenses'],
  [P.serviceRead, /^(sla|sla report|sla rapport)$/i, '/service/sla', 'sla'],
  [P.financeCostRead, /^(margins|marginer|marginar)$/i, '/reports/margins', 'margins'],
] as const;

/** Closed set of local intents. User text is always a single encoded parameter, never a route or a model prompt. */
export function workIntent(input: string, permissions: readonly string[]) {
  const value = input.trim().replace(/^(?:please |kan du )?(?:show me |show |open |find |vis meg |vis |finn |åpne |opne )/i, '').trim();
  for (const [permission, match, to, key] of shortcuts) {
    if (match.test(value)) return permissions.includes(permission) ? { key, to } : null;
  }
  const ticket = /^(?:#(?=\d+$)|(?:tickets?|saker|sak) (?:about |om )?#?)(.+)$/i.exec(value);
  if (ticket) return permissions.includes(P.serviceRead)
    ? { key: 'findTickets', to: '/tickets?show=all&search=' + encodeURIComponent(ticket[1]!.trim()) } : null;
  const customer = /^(?:customer|company|kunde|bedrift|verksemd) (.+)$/i.exec(value);
  return customer && permissions.includes(P.customersRead)
    ? { key: 'customer', to: '/organizations?search=' + encodeURIComponent(customer[1]!.trim()) } : null;
}
