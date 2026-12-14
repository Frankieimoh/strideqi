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
