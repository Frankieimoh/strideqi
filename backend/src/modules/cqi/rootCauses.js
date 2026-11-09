// Root cause analysis (requirements section 10.2): fishbone categories,
// how often an activity runs, and how a plan's gap was found.

export const CAUSE_CATEGORIES = [
  'health_workers',
  'clients_community',
  'processes',
  'tools_supplies',
  'documentation_data',
  'management_policy',
  'environment'
];

export const CATEGORY_LABELS = {
  health_workers: 'Health workers',
  clients_community: 'Clients and community',
  processes: 'Processes and methods',
  tools_supplies: 'Tools, supplies and equipment',
  documentation_data: 'Documentation and data',
  management_policy: 'Management and policy',
  environment: 'Environment'
};

export const FREQUENCIES = ['once', 'daily', 'weekly', 'monthly', 'every_visit'];

export const FREQUENCY_LABELS = {
  once: 'Once',
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
  every_visit: 'At every visit'
};

export const GAP_SOURCES = [
  'self_assessment',
  'supervisory_visit',
  'recommendation',
  'dqa',
  'client_feedback',
  'other'
];

export const GAP_SOURCE_LABELS = {
  self_assessment: 'Facility self-assessment',
  supervisory_visit: 'Supervisory or TA visit',
  recommendation: 'Recommendation from the supervisory team',
  dqa: 'Data quality assessment (DQA)',
  client_feedback: 'Client feedback or complaint',
  other: 'Other'
};

/** "RC1", "RC2"… in the order causes are listed on the plan. */
export function causeCodes(causes) {
  return new Map(causes.map((c, index) => [String(c.id), `RC${index + 1}`]));
}

const WORDS = (text) => String(text || '').toLowerCase().match(/[a-z0-9]+/g) || [];
const SMALL = new Set(['the', 'a', 'an', 'of', 'and', 'or', 'to', 'in', 'on', 'for', 'at', 'is', 'are', 'not', 'no', 'with', 'by', 'from', 'who', 'their', 'our']);

/**
 * True when a cause is short and mostly repeats words of the problem
 * ("Low viral load coverage" for a viral load coverage problem): it names
 * the gap rather than why it happens. Advice only; never blocks saving.
 */
export function repeatsProblem(statement, problem) {
  const cause = WORDS(statement).filter((w) => !SMALL.has(w));
  if (!cause.length || cause.length > 6) return false;
  const problemWords = new Set(WORDS(problem).filter((w) => !SMALL.has(w)));
  problemWords.add('low');
  problemWords.add('poor');
  problemWords.add('inadequate');
  const shared = cause.filter((w) => problemWords.has(w)).length;
  return shared >= 2 && shared / cause.length >= 0.6;
}
