// Results against SMART objectives (requirements section 13): shared wording
// for the plan's Results tab, the M&E Verification page and the dashboard.

export const KIND_LABEL = { baseline: 'Baseline', monthly: 'Monthly', endline: 'Endline' };

export const RESULT_STATUS = {
  submitted: { label: 'Waiting for M&E', style: 'bg-[#fff1d6] text-[#8a4b08]' },
  verified: { label: 'Verified', style: 'bg-[#d9efe9] text-[#064b3e]' },
  returned: { label: 'Returned', style: 'bg-[#fde8e4] text-[#8f2b1c]' }
};

export const isPercentUnit = (unit) => /percent|%/i.test(String(unit || ''));

const trim = (n) => {
  if (n == null || !Number.isFinite(Number(n))) return '–';
  const v = Math.round(Number(n) * 10) / 10;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
};

/** "60%" or "14 days". */
export function valueText(value, unit) {
  if (value == null) return '–';
  if (isPercentUnit(unit)) return `${trim(value)}%`;
  return unit ? `${trim(value)} ${unit.toLowerCase()}` : trim(value);
}

/** "28 of 47 (59.6%)" for a count, otherwise the value with its unit. */
export function resultText(result, unit) {
  if (result?.numerator != null && result?.denominator != null) {
    return `${trim(result.numerator)} of ${trim(result.denominator)} (${valueText(result.value, unit)})`;
  }
  return valueText(result?.value, unit);
}

const monthName = (ym) => {
  const [y, m] = String(ym).split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
};
export const shortDay = (value) =>
  value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

/** "Oct 2026" for a month, "1 Jul to 30 Sep 2026" for a period. */
export function periodText(result) {
  if (!result) return '';
  if (result.kind === 'monthly') return monthName(result.period_start.slice(0, 7));
  return `${shortDay(result.period_start)} to ${shortDay(result.period_end)}`;
}

export { monthName };

/** Today's month as YYYY-MM, and the month before it. */
export function thisMonth(today = new Date()) {
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
}
export function lastMonth(today = new Date()) {
  const d = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  return thisMonth(d);
}

/** How far from baseline towards target, 0 to 100 (can go beyond either end). */
export function towardsTarget(baseline, latest, target) {
  const b = Number(baseline);
  const l = Number(latest);
  const t = Number(target);
  if (![b, l, t].every(Number.isFinite) || t === b || baseline == null || latest == null || target == null) return null;
  return Math.round(((l - b) / (t - b)) * 100);
}
