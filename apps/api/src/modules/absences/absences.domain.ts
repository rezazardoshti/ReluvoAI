export type DayPart = 'full' | 'am' | 'pm';
export interface AbsenceDay {
  day: string;
  part: DayPart;
  units: number;
  accountId?: string;
  calendarVersion?: number;
  accountVersion?: number;
}
export function absenceDays(start: string, end: string) {
  const out: string[] = [];
  for (let d = Date.parse(start + 'T00:00:00Z'); d <= Date.parse(end + 'T00:00:00Z'); d += 86400000)
    out.push(new Date(d).toISOString().slice(0, 10));
  return out;
}
export function calculateLeaveBalance(
  account: {
    entitlement_days: number | string;
    carryover_days: number | string;
    opening_used_days: number | string;
    adjustment_days: number | string;
    carryover_until: string | null;
  },
  charges: { day: string; units: number; status: string }[],
  today: string,
) {
  let base = (Number(account.entitlement_days) + Number(account.adjustment_days)) * 2,
    carry = Number(account.carryover_days) * 2;
  const opening = Number(account.opening_used_days) * 2,
    old = Math.min(carry, opening);
  carry -= old;
  base -= opening - old;
  let used = opening,
    reserved = 0;
  for (const charge of [...charges].sort((a, b) => a.day.localeCompare(b.day))) {
    const take =
      !account.carryover_until || charge.day <= account.carryover_until
        ? Math.min(carry, charge.units)
        : 0;
    carry -= take;
    base -= charge.units - take;
    if (charge.status === 'pending') reserved += charge.units;
    else used += charge.units;
  }
  const expired = account.carryover_until && today > account.carryover_until ? carry : 0;
  const available = base + carry - expired;
  return {
    used: used / 2,
    reserved: reserved / 2,
    remaining: (available + reserved) / 2,
    available: available / 2,
    expired: expired / 2,
    valid: base >= 0,
  };
}

export function sicknessDuration(start: string, end: string | null, today: string) {
  const until = end ?? today;
  return Math.max(
    0,
    Math.floor((Date.parse(until + 'T00:00:00Z') - Date.parse(start + 'T00:00:00Z')) / 86400000) +
      1,
  );
}
