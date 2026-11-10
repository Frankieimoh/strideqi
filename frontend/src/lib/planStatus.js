// Shared by the plans list and the plan workspace so labels and colours always match.
export const STATUS = {
  draft: { label: 'Draft', group: 'draft', className: 'bg-[#edf2f0] text-[#4d6660]' },
  revision_required: { label: 'Returned for revision', short: 'Returned', group: 'returned', className: 'border border-[#f1d6a4] bg-[#fff4e0] text-[#8a4b08]' },
  submitted: { label: 'In review', group: 'review', className: 'bg-[#e3edfb] text-[#1d4f91]' },
  under_review: { label: 'In review', group: 'review', className: 'bg-[#e3edfb] text-[#1d4f91]' },
  approved: { label: 'Approved', group: 'approved', className: 'bg-[#d9efe9] text-[#064b3e]' },
  rejected: { label: 'Rejected', group: 'rejected', className: 'bg-[#fde8e4] text-[#8f2b1c]' }
};

export const STAGE_LABELS = {
  lga_supervisor: 'LGA CQI Supervisor',
  state_coordinator: 'State CQI Coordinator',
  gon_administrator: 'GON Administrator'
};

export const statusLabel = (status, { short = false } = {}) =>
  (short && STATUS[status]?.short) || STATUS[status]?.label || status;

// The plan workspace tabs, in order. Each one is a URL: /plans/:reference/:tab
export const PLAN_TABS = ['overview', 'causes', 'objectives', 'actions', 'progress', 'results', 'review'];
