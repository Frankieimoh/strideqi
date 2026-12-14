// Reports (requirements section 14): who may use them, labels and columns.
// Pure, so the unit tests can load it without a database.

export const REPORT_ROLES = new Set([
  'super_admin', 'national_admin', 'state_admin', 'state_coordinator',
  'lga_supervisor', 'me_officer', 'facility_focal', 'gon_administrator'
]);

// GON Administrators see plan reports for their state's plans at or past GON review only.
export const PLAN_REPORTS = new Set(['plans', 'results', 'activities']);

export const REPORTS = {
  team_registry: {
    title: 'CQI Team Registry',
    description: 'Everyone with a CQI role, from national to facility level, and facilities that have no Focal Person yet.',
    columns: [
      ['level', 'Level'], ['state', 'State'], ['lga', 'LGA'], ['facility', 'Facility'], ['facility_type', 'Facility type'],
      ['name', 'Name'], ['role', 'Role'], ['email', 'Email'], ['since', 'In this role since']
    ]
  },
  plans: {
    title: 'Plan Title/Aim',
    description: 'Which plan each facility is working on, with approval status, progress and the quarter it started.',
    columns: [
      ['reference_no', 'Reference'], ['state', 'State'], ['lga', 'LGA'], ['facility', 'Facility'], ['facility_type', 'Facility type'],
      ['title', 'Plan title/aim'], ['quarter', 'Quarter'], ['approval_status', 'Approval status'],
      ['progress_status', 'Progress status'], ['average_progress', 'Average progress (%)'], ['activities', 'Activities done'],
      ['gap_source', 'How the gap was found'], ['approved_on', 'Approved on'], ['completed_on', 'Completed on']
    ]
  },
  results: {
    title: 'Results against target',
    description: 'Each objective on approved plans: baseline, latest result, endline and target, and whether M&E verified them.',
    columns: [
      ['reference_no', 'Reference'], ['state', 'State'], ['lga', 'LGA'], ['facility', 'Facility'],
      ['objective', 'Objective'], ['unit', 'Unit'], ['baseline', 'Baseline'], ['baseline_check', 'Baseline checked'],
      ['latest_month', 'Latest month'], ['latest', 'Latest result'], ['latest_check', 'Latest checked'],
      ['endline', 'Endline'], ['endline_check', 'Endline checked'], ['target', 'Target'], ['target_date', 'Target date'],
      ['towards_target', 'Towards target (%)'], ['median', 'Median of verified'], ['run_chart', 'Run chart']
    ]
  },
  activities: {
    title: 'Activities status',
    description: 'Each activity (change idea) on approved plans: who is responsible, due date, status, progress and days overdue.',
    columns: [
      ['reference_no', 'Plan'], ['activity_ref', 'Activity'], ['state', 'State'], ['lga', 'LGA'], ['facility', 'Facility'],
      ['title', 'Activity title'], ['responsible', 'Responsible'], ['due_date', 'Due date'], ['frequency', 'How often'],
      ['status', 'Status'], ['progress', 'Progress (%)'], ['days_overdue', 'Days overdue'], ['expected_output', 'Expected output']
    ]
  },
  recommendations: {
    title: 'Recommendations log',
    description: 'Every recommendation you can see: who made it, to whom, its status, how long it has been open and any plan started from it.',
    columns: [
      ['made_on', 'Made on'], ['author', 'From'], ['author_role', 'Their role'], ['target', 'To'], ['kind', 'Kind'],
      ['title', 'Title'], ['status', 'Status'], ['reply_by', 'Reply by'], ['days_open', 'Days open'], ['plans_started', 'Plans started']
    ]
  }
};

export const ROLE_LABELS = {
  super_admin: 'Super Administrator',
  national_admin: 'National Administrator',
  state_admin: 'State Administrator',
  state_coordinator: 'State CQI Coordinator',
  lga_supervisor: 'LGA CQI Supervisor',
  facility_focal: 'Facility CQI Focal Person',
  facility_team_member: 'Facility CQI Team Member',
  gon_administrator: 'GON Administrator',
  me_officer: 'M&E Officer'
};

export const LEVEL_LABELS = { national: 'National', state: 'State', lga: 'LGA', facility: 'Facility' };

export const APPROVAL_LABELS = {
  draft: 'Draft',
  submitted: 'In review',
  under_review: 'In review',
  revision_required: 'Returned for revision',
  approved: 'Approved',
  rejected: 'Rejected'
};

export const STAGE_LABELS = {
  lga_supervisor: 'LGA review',
  state_coordinator: 'State review',
  gon_administrator: 'GON review'
};

export const GAP_SOURCE_LABELS = {
  self_assessment: 'Facility self-assessment',
  supervisory_visit: 'Supervisory or TA visit',
  recommendation: 'Recommendation from the supervisory team',
  dqa: 'Data quality assessment',
  client_feedback: 'Client feedback or complaint',
  other: 'Other'
};

export const ACTIVITY_STATUS_LABELS = {
  pending: 'Not started', in_progress: 'In progress', completed: 'Completed', blocked: 'Blocked', cancelled: 'Cancelled'
};
export const FREQUENCY_LABELS = { once: 'Once', daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', every_visit: 'At every visit' };
export const RESULT_CHECK_LABELS = { submitted: 'Not verified yet', verified: 'Verified', returned: 'Returned' };
export const REC_STATUS_LABELS = { open: 'Waiting for a reply', acknowledged: 'Acknowledged', addressed: 'Addressed', withdrawn: 'Withdrawn' };

/** '2026-11-03' → '2026 Q4'. */
export function quarterOf(day) {
  if (!day) return '';
  const [y, m] = String(day).slice(0, 10).split('-').map(Number);
  return `${y} Q${Math.floor((m - 1) / 3) + 1}`;
}

export function approvalLabel(status, stageRole) {
  if ((status === 'under_review' || status === 'submitted') && STAGE_LABELS[stageRole]) return `In review: ${STAGE_LABELS[stageRole]}`;
  return APPROVAL_LABELS[status] || status;
}

export function progressStatus(plan) {
  if (['completed', 'closed'].includes(plan.implementation_status)) return 'Completed';
  if (plan.approval_status !== 'approved') return 'Not started (plan not approved yet)';
  return Number(plan.average_progress) > 0 ? 'In progress' : 'Not started';
}

/** A value for a cell: numbers stay numbers; dates as YYYY-MM-DD; empty as ''. */
export function cell(value) {
  if (value === null || value === undefined) return '';
  return value;
}

/** Can this set of role assignments use the report? */
export function canUseReport(roles, name) {
  const codes = roles.map((r) => r.code);
  if (!codes.some((c) => REPORT_ROLES.has(c))) return false;
  const onlyGon = codes.filter((c) => REPORT_ROLES.has(c)).every((c) => c === 'gon_administrator');
  if (onlyGon) return PLAN_REPORTS.has(name);
  return Boolean(REPORTS[name]);
}

/** Reports offered to this user, in display order. */
export function reportsFor(roles) {
  return Object.keys(REPORTS).filter((name) => canUseReport(roles, name));
}
