// One unresolved save per employee in this tab. Never store hours, notes or customer data.
const fallback = new Map<string, string>();
export function read(slot: string) {
  try { return sessionStorage.getItem(slot); }
  catch { return fallback.get(slot) ?? null; }
}
export function remember(slot: string, key: string | null) {
  try {
    if (key) sessionStorage.setItem(slot, key);
    else sessionStorage.removeItem(slot);
  } catch {
    if (key) fallback.set(slot, key);
    else fallback.delete(slot);
  }
}
