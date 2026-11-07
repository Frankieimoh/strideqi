import { smartReview } from './smart.js';

// Database numerics arrive as strings; smartReview expects numbers.
const toNumber = (value) => (value === null || value === undefined || value === '' ? null : Number(value));

// Plain dates stay as they are. Older version snapshots stored dates as full
// timestamps (local midnight converted to UTC), so read those back in local time.
const localDay = (date) => [
  date.getFullYear(),
  String(date.getMonth() + 1).padStart(2, '0'),
  String(date.getDate()).padStart(2, '0')
].join('-');

const dateText = (value) => {
  if (!value) return null;
  if (value instanceof Date) return localDay(value);
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? text.slice(0, 10) : localDay(parsed);
};

/** SMART rule check for an objective as stored in the database. */
export function reviewStoredObjective(o) {
  return smartReview({
    ...o,
    baseline: toNumber(o.baseline),
    target: toNumber(o.target),
    target_date: dateText(o.target_date)
  });
}

const SMART_FIXES = {
  specific: 'write a clearer statement (at least 25 characters)',
  measurable: 'add a baseline, target and unit',
  achievable: 'explain why it is achievable',
  relevant: 'explain why it matters',
  time_bound: 'set a target date in the future'
};

export const MIN_PROBLEM_STATEMENT = 20;

/**
 * The checks a plan must pass before the Focal Person can submit it.
 * Objectives must be in the same order the objectives endpoint returns them,
 * so "Objective 2" means the same thing on every screen.
 */
export function planChecklist(plan, objectives = [], actions = []) {
  const labelFor = new Map(objectives.map((o, index) => [String(o.id), `Objective ${index + 1}`]));

  const smartIssues = objectives.flatMap((o) => {
    const { checks } = reviewStoredObjective(o);
    const missing = Object.keys(SMART_FIXES).filter((key) => !checks[key]);
    return missing.length
      ? [`${labelFor.get(String(o.id))}: ${missing.map((key) => SMART_FIXES[key]).join('; ')}`]
      : [];
  });

  const linked = new Set(actions.map((a) => a.objective_id && String(a.objective_id)).filter(Boolean));
  const unlinkedObjectives = objectives
    .filter((o) => !linked.has(String(o.id)))
    .map((o) => `${labelFor.get(String(o.id))} has no activity`);

  const activityIssues = actions.flatMap((a) => {
    const gaps = [];
    if (!a.assigned_to) gaps.push('an owner');
    if (!a.due_date) gaps.push('a due date');
    return gaps.length ? [`"${a.title}": add ${gaps.join(' and ')}`] : [];
  });

  const checks = [
    {
      key: 'problem_statement',
      label: 'Problem statement written',
      issues: (plan?.description || '').trim().length >= MIN_PROBLEM_STATEMENT
        ? []
        : ['Describe the gap: which clients, how big, and since when']
    },
    {
      key: 'has_objective',
      label: 'At least one SMART objective',
      issues: objectives.length ? [] : ['Add a SMART objective']
    },
    { key: 'objectives_smart', label: 'Every objective passes SMART review', issues: objectives.length ? smartIssues : [] },
    {
      key: 'objectives_have_activities',
      label: 'Every objective has an activity',
      issues: actions.length || !objectives.length ? unlinkedObjectives : ['Add at least one activity']
    },
    { key: 'activities_complete', label: 'Every activity has an owner and due date', issues: activityIssues }
  ].map((check) => ({ ...check, ok: check.issues.length === 0 }));

  const passed = checks.filter((check) => check.ok).length;
  return { checks, passed, total: checks.length, ready: passed === checks.length };
}

const OBJECTIVE_FIELDS = { statement: 'statement', baseline: 'baseline', target: 'target', unit: 'unit', target_date: 'target date' };

const show = (value) => {
  if (value === null || value === undefined || value === '') return 'empty';
  return /^-?\d+(\.\d+)?$/.test(String(value)) ? String(Number(value)) : String(value);
};
const same = (a, b) => {
  const na = toNumber(a);
  const nb = toNumber(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na === nb;
  return show(a) === show(b);
};

/** Plain-language list of what changed between two submitted version snapshots. */
export function compareVersions(previous, current) {
  if (!previous || !current) return [];
  const changes = [];

  if (show(previous.plan?.title) !== show(current.plan?.title)) changes.push('Plan title changed.');
  if (show(previous.plan?.description) !== show(current.plan?.description)) changes.push('Problem statement changed.');

  const before = new Map((previous.objectives || []).map((o) => [String(o.id), o]));
  (current.objectives || []).forEach((o, index) => {
    const label = `Objective ${index + 1}`;
    const old = before.get(String(o.id));
    if (!old) {
      changes.push(`${label} added.`);
      return;
    }
    for (const [field, name] of Object.entries(OBJECTIVE_FIELDS)) {
      const a = field === 'target_date' ? dateText(old[field]) : old[field];
      const b = field === 'target_date' ? dateText(o[field]) : o[field];
      if (same(a, b)) continue;
      changes.push(field === 'statement'
        ? `${label}: statement reworded.`
        : `${label}: ${name} ${show(a) === 'empty' ? 'added' : 'changed'} (was ${show(a)}, now ${show(b)}).`);
    }
    before.delete(String(o.id));
  });
  for (const old of before.values()) changes.push(`Objective removed: "${old.statement}".`);

  const oldActions = new Map((previous.actions || []).map((a) => [String(a.id), a]));
  for (const a of current.actions || []) {
    const old = oldActions.get(String(a.id));
    if (!old) {
      changes.push(`Activity "${a.title}" added.`);
      continue;
    }
    if (old.title !== a.title) changes.push(`Activity "${old.title}" renamed to "${a.title}".`);
    if (show(old.assigned_to) !== show(a.assigned_to)) {
      changes.push(`Activity "${a.title}": responsible person ${old.assigned_to ? 'changed' : 'added'}.`);
    }
    if (dateText(old.due_date) !== dateText(a.due_date)) {
      changes.push(`Activity "${a.title}": due date ${old.due_date ? 'changed' : 'added'} (now ${show(dateText(a.due_date))}).`);
    }
    if (show(old.objective_id) !== show(a.objective_id)) changes.push(`Activity "${a.title}" linked to a different objective.`);
    oldActions.delete(String(a.id));
  }
  for (const old of oldActions.values()) changes.push(`Activity "${old.title}" removed.`);

  return changes;
}
