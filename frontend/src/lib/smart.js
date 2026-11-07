// Mirrors backend/src/modules/cqi/smart.js so the form can show the SMART
// check while the user types. The server repeats the check on save and on submit,
// so if these ever drift apart the server's answer is the one that counts.

export const SMART_CRITERIA = [
  { key: 'specific', letter: 'S', label: 'Specific', hint: 'Say clearly what will improve, for which clients (at least 25 characters).' },
  { key: 'measurable', letter: 'M', label: 'Measurable', hint: 'Add a baseline, a target and a unit.' },
  { key: 'achievable', letter: 'A', label: 'Achievable', hint: 'Explain why this target is realistic for your facility.' },
  { key: 'relevant', letter: 'R', label: 'Relevant', hint: 'Explain why this matters for your clients or programme.' },
  { key: 'time_bound', letter: 'T', label: 'Time-bound', hint: 'Set a target date in the future.' }
];

const hasText = (value) => typeof value === 'string' && value.trim().length > 0;
const isNumber = (value) => value !== '' && value !== null && value !== undefined && Number.isFinite(Number(value));

function isFutureDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || '').slice(0, 10))) return false;
  const [year, month, day] = String(value).slice(0, 10).split('-').map(Number);
  const date = Date.UTC(year, month - 1, day);
  const now = new Date();
  return date > Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
}

export function smartCheck(o) {
  const checks = {
    specific: typeof o.statement === 'string' && o.statement.trim().length >= 25,
    measurable: isNumber(o.baseline) && isNumber(o.target) && hasText(o.unit),
    achievable: hasText(o.feasibility_evidence),
    relevant: hasText(o.relevance_rationale),
    time_bound: isFutureDate(o.target_date)
  };
  return { checks, score: Object.values(checks).filter(Boolean).length };
}

const UNIT_LABELS = { Percent: '%', '%': '%' };

/** "71%" or "12 Days"; trailing zeros from the database are dropped. */
export function formatValue(value, unit) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  const text = Number.isFinite(number) ? String(number) : String(value);
  if (UNIT_LABELS[unit]) return `${text}${UNIT_LABELS[unit]}`;
  return unit ? `${text} ${unit.toLowerCase()}` : text;
}

export const formatLongDate = (value) =>
  value
    ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : null;
