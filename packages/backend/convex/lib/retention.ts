/**
 * Retention math for the admin panel (pure; unit-tested). Days are UTC "YYYY-MM-DD".
 *
 * - Dn retention ("classic"): of the users who signed up on a day at least n days ago, the share who were
 *   active exactly n days after signing up.
 * - Weekly cohorts: users grouped by the Monday of their sign-up week; for week k after that, the share of the
 *   cohort with any active day in that week.
 *
 * Activity is only known from the day tracking started (the first userDays row), so users who signed up
 * before that are left out — otherwise every old account would count as "churned".
 */

const DAY = 86_400_000;
const toMs = (day: string) => Date.parse(`${day}T00:00:00Z`);
const toDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const shiftDay = (day: string, days: number) => toDay(toMs(day) + days * DAY);

export function weekStart(day: string): string {
  const ms = toMs(day);
  const weekday = (new Date(ms).getUTCDay() + 6) % 7; // Monday = 0
  return toDay(ms - weekday * DAY);
}

export interface RetentionUser {
  id: string;
  signupDay: string;
}

export interface RetentionPoint {
  n: number;
  eligible: number;
  retained: number;
  /** 0..1, null when nobody is eligible yet */
  rate: number | null;
}

export interface Cohort {
  week: string;
  size: number;
  /** Share active in week k (k = 0 is the sign-up week); null for weeks that haven't started */
  weeks: (number | null)[];
}

export function dayRetention(
  users: RetentionUser[],
  activity: Map<string, Set<string>>,
  today: string,
  trackingStart: string | null,
  ns: number[] = [1, 7, 30]
): RetentionPoint[] {
  return ns.map((n) => {
    let eligible = 0;
    let retained = 0;
    if (trackingStart) {
      for (const user of users) {
        if (user.signupDay < trackingStart) continue;
        const target = shiftDay(user.signupDay, n);
        if (target > today) continue;
        eligible++;
        if (activity.get(user.id)?.has(target)) retained++;
      }
    }
    return { n, eligible, retained, rate: eligible ? retained / eligible : null };
  });
}

export function weeklyCohorts(
  users: RetentionUser[],
  activity: Map<string, Set<string>>,
  today: string,
  trackingStart: string | null,
  count = 8
): Cohort[] {
  if (!trackingStart) return [];
  const thisWeek = weekStart(today);
  const cohorts: Cohort[] = [];
  for (let back = count - 1; back >= 0; back--) {
    const week = shiftDay(thisWeek, -7 * back);
    const members = users.filter((user) => user.signupDay >= trackingStart && weekStart(user.signupDay) === week);
    const weeks: (number | null)[] = [];
    for (let k = 0; k < count; k++) {
      const from = shiftDay(week, 7 * k);
      if (from > today) {
        weeks.push(null);
        continue;
      }
      if (!members.length) {
        weeks.push(0);
        continue;
      }
      const to = shiftDay(from, 6);
      const active = members.filter((user) => {
        const days = activity.get(user.id);
        if (!days) return false;
        for (const day of days) if (day >= from && day <= to) return true;
        return false;
      }).length;
      weeks.push(active / members.length);
    }
    cohorts.push({ week, size: members.length, weeks });
  }
  return cohorts;
}
