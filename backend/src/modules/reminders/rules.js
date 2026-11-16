// When deadline reminders are sent (agreed 16 November 2026). Pure functions,
// so the unit tests can load them without a database.

export const DUE_SOON_DAYS = 3;     // remind the responsible person this many days before the due date
export const OVERDUE_REPEAT_DAYS = 7; // then, while overdue, once a week
export const REVIEW_REPEAT_DAYS = 3;  // a review past its allowed days: every 3 days until decided

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days from today to a YYYY-MM-DD date (negative when it has passed). */
export function daysUntil(dueDate, today) {
  const a = Date.UTC(...today.split('-').map((n, i) => (i === 1 ? Number(n) - 1 : Number(n))));
  const b = Date.UTC(...dueDate.split('-').map((n, i) => (i === 1 ? Number(n) - 1 : Number(n))));
  return Math.round((b - a) / DAY_MS);
}

/**
 * Which reminder an open activity is due for today, or null. The key names
 * the reminder so each is sent once: 'soon', then 'overdue-0' on the first
 * day late, 'overdue-1' a week later, and so on.
 */
export function activityReminder(dueDate, today) {
  if (!dueDate) return null;
  const days = daysUntil(dueDate, today);
  if (days >= 0 && days <= DUE_SOON_DAYS) return { key: 'soon', days };
  if (days < 0) {
    const late = -days;
    return { key: `overdue-${Math.floor((late - 1) / OVERDUE_REPEAT_DAYS)}`, late };
  }
  return null;
}

/** Which reminder a review waiting since `since` with `allowedDays` is due for, or null. */
export function reviewReminder(since, allowedDays, now = new Date()) {
  const due = new Date(new Date(since).getTime() + allowedDays * DAY_MS);
  const lateMs = now.getTime() - due.getTime();
  if (lateMs <= 0) return null;
  const waited = Math.floor((now.getTime() - new Date(since).getTime()) / DAY_MS);
  return { key: `late-${Math.floor(lateMs / (REVIEW_REPEAT_DAYS * DAY_MS))}`, waited };
}

export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
