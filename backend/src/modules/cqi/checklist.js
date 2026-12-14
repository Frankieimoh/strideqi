import { smartReview } from './smart.js';
import { causeCodes, CATEGORY_LABELS } from './rootCauses.js';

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
 * so "Objective 2" means the same thing on every screen; causes likewise, so
 * "RC3" matches the Root Causes tab. Actions carry root_cause_ids.
 */
// beforePhotoSpots: the plan's photo spots that have a before photo (keys),
// only looked at when the plan has photo spots (board 16).
export function planChecklist(plan, objectives = [], actions = [], causes = [], beforePhotoSpots = []) {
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
    if (!a.assigned_to) gaps.push('a responsible person');
    if (!a.due_date) gaps.push('a due date');
    if (!(a.expected_output || '').trim()) gaps.push('an expected output');
    if (!gaps.length) return [];
    const list = gaps.length > 1 ? `${gaps.slice(0, -1).join(', ')} and ${gaps.at(-1)}` : gaps[0];
    return [`"${a.title}": add ${list}`];
  });

  const noBaseline = objectives
    .filter((o) => !o.has_baseline)
    .map((o) => `${labelFor.get(String(o.id))}: enter the baseline count and where it came from on the SMART Objectives tab`);

  const codes = causeCodes(causes);
  const priority = causes.filter((c) => c.is_priority);
  const addressed = new Set(actions.flatMap((a) => (a.root_cause_ids || []).map(String)));
  const unaddressed = priority
    .filter((c) => !addressed.has(String(c.id)))
    .map((c) => `${codes.get(String(c.id))} ${c.statement} has no activity`);

  let checks = [
    {
      key: 'problem_statement',
      label: 'Problem statement written',
      issues: (plan?.description || '').trim().length >= MIN_PROBLEM_STATEMENT
        ? []
        : ['Describe the gap: which clients, how big, and since when']
    },
    {
      key: 'gap_source',
      label: 'How the gap was found chosen',
      issues: plan?.gap_source ? [] : ['Choose how the gap was found']
    },
    {
      key: 'has_priority_cause',
      label: 'At least one priority root cause',
      issues: priority.length
        ? []
        : [causes.length ? 'Tick Priority on the causes your team will work on' : 'List the root causes on the Root Causes tab']
    },
    {
      key: 'causes_have_activities',
      label: 'Every priority root cause has an activity',
      // Nothing to check yet is not a pass: the check waits for priority causes.
      issues: priority.length ? unaddressed : ['Mark the priority root causes first, then link an activity to each']
    },
    {
      key: 'has_objective',
      label: 'At least one SMART objective',
      issues: objectives.length ? [] : ['Add a SMART objective']
    },
    {
      key: 'objectives_smart',
      label: 'Every objective passes SMART review',
      issues: objectives.length ? smartIssues : ['Add a SMART objective first']
    },
    {
      key: 'baselines_recorded',
      label: 'Baseline numbers recorded for every objective',
      issues: objectives.length ? noBaseline : ['Add a SMART objective first, with its baseline']
    },
    {
      key: 'objectives_have_activities',
      label: 'Every objective has an activity',
      issues: !objectives.length ? ['Add a SMART objective first']
        : actions.length ? unlinkedObjectives : ['Add at least one activity']
    },
    {
      key: 'activities_complete',
      label: 'Every activity has a responsible person, due date and expected output',
      issues: actions.length ? activityIssues : ['Add an activity first']
    }
  ];
  const spots = Array.isArray(plan?.photo_spots) ? plan.photo_spots : [];
  if (spots.length) {
    const have = new Set(beforePhotoSpots.map(String));
    checks.push({
      key: 'before_photos',
      label: 'A before photo of every photo spot',
      issues: spots.filter((s) => !have.has(s.key)).map((s) => `Add a before photo: ${s.label}`)
    });
  }
  checks = checks.map((check) => ({ ...check, ok: check.issues.length === 0 }));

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

  // Root causes (versions submitted before root causes existed have none).
  const oldCauses = new Map((previous.root_causes || []).map((c) => [String(c.id), c]));
  for (const cause of current.root_causes || []) {
    const old = oldCauses.get(String(cause.id));
    const where = CATEGORY_LABELS[cause.category] ?? cause.category;
    if (!old) {
      changes.push(`Root cause added under ${where}: "${cause.statement}"${cause.is_priority ? ' (priority)' : ''}.`);
      continue;
    }
    if (old.statement !== cause.statement) changes.push(`Root cause "${old.statement}" reworded to "${cause.statement}".`);
    if (old.category !== cause.category) changes.push(`Root cause "${cause.statement}" moved to ${where}.`);
    if (Boolean(old.is_priority) !== Boolean(cause.is_priority)) {
      changes.push(`Root cause "${cause.statement}" ${cause.is_priority ? 'marked as priority' : 'no longer a priority'}.`);
    }
    oldCauses.delete(String(cause.id));
  }
  for (const old of oldCauses.values()) changes.push(`Root cause removed: "${old.statement}".`);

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
    if ((old.expected_output || '') !== (a.expected_output || '')) {
      changes.push(`Activity "${a.title}": expected output ${old.expected_output ? 'changed' : 'added'}.`);
    }
    if (previous.root_causes && current.root_causes) {
      const before = [...(old.root_cause_ids || [])].map(String).sort().join(',');
      const after = [...(a.root_cause_ids || [])].map(String).sort().join(',');
      if (before !== after) changes.push(`Activity "${a.title}" now addresses different root causes.`);
    }
    oldActions.delete(String(a.id));
  }
  for (const old of oldActions.values()) changes.push(`Activity "${old.title}" removed.`);

  return changes;
}
