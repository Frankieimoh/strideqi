// Shared wording for CQI meetings (board 16).
export const TYPE_LABEL = { monthly: 'Monthly CQI meeting', quarterly: 'Quarterly CQI meeting', extra: 'Extra meeting' };

export const ROLES_PRESENT = [
  'Facility in-charge',
  'CQI Focal Person',
  'Doctor',
  'Nurse or midwife',
  'Laboratory',
  'Pharmacy',
  'Data or M&E',
  'Adherence counsellor or case manager',
  'Community or client representative'
];

export const shortDate = (value) =>
  value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

// Whole days from today to the end of a meeting period (0 on its last day).
export function daysLeft(periodEnd, today = new Date()) {
  const end = new Date(`${String(periodEnd).slice(0, 10)}T00:00:00`);
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.max(0, Math.round((end - start) / 86400000));
}

export const daysAgo = (value, today = new Date()) => {
  if (!value) return '';
  const n = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()) - new Date(`${String(value).slice(0, 10)}T00:00:00`)) / 86400000);
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
};

// The meeting state of a facility this period: met, incomplete or none.
export const meetingStatus = (f) => (f.met_this_period ? 'met' : f.incomplete_this_period ? 'incomplete' : 'none');

// What a meeting needs to count, as the backend checks it (meetings/rules.js).
export const COUNTS_WHEN = [
  'How many people attended',
  'At least one CQI plan reviewed, with what was discussed',
  'The decisions made, in a full sentence'
];
