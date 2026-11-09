// Root cause analysis (requirements section 10.2). Mirrors
// backend/src/modules/cqi/rootCauses.js: keep the two in step.

// Fishbone categories, in diagram order: the first four sit above the spine.
export const CAUSE_CATEGORIES = [
  { value: 'health_workers', label: 'Health workers', hint: 'Skills, numbers, workload, attitude' },
  { value: 'clients_community', label: 'Clients and community', hint: 'Knowledge, cost, distance, stigma, support at home' },
  { value: 'processes', label: 'Processes and methods', hint: 'How the work is organised, steps that are missed' },
  { value: 'tools_supplies', label: 'Tools, supplies and equipment', hint: 'Stock-outs, broken equipment, missing forms' },
  { value: 'documentation_data', label: 'Documentation and data', hint: 'Registers, EMR, reports' },
  { value: 'management_policy', label: 'Management and policy', hint: 'Supervision, review meetings, guidelines' },
  { value: 'environment', label: 'Environment', hint: 'Space, opening hours, power, water' }
];

export const CATEGORY_LABEL = Object.fromEntries(CAUSE_CATEGORIES.map((c) => [c.value, c.label]));

export const FREQUENCIES = [
  { value: 'once', label: 'Once' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'every_visit', label: 'At every visit' }
];

export const FREQUENCY_LABEL = Object.fromEntries(FREQUENCIES.map((f) => [f.value, f.label]));

export const GAP_SOURCES = [
  { value: 'self_assessment', label: 'Facility self-assessment (our own data or registers)' },
  { value: 'supervisory_visit', label: 'Supervisory or TA visit' },
  { value: 'recommendation', label: 'Recommendation from the supervisory team' },
  { value: 'dqa', label: 'Data quality assessment (DQA)' },
  { value: 'client_feedback', label: 'Client feedback or complaint' },
  { value: 'other', label: 'Other' }
];

export const GAP_SOURCE_LABEL = Object.fromEntries(GAP_SOURCES.map((g) => [g.value, g.label]));

const WORDS = (text) => String(text || '').toLowerCase().match(/[a-z0-9]+/g) || [];
const SMALL = new Set(['the', 'a', 'an', 'of', 'and', 'or', 'to', 'in', 'on', 'for', 'at', 'is', 'are', 'not', 'no', 'with', 'by', 'from', 'who', 'their', 'our']);

/** Same rule as the server: a short cause that mostly repeats the problem's words. */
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
