import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  BadgeCheck,
  ChevronRight,
  CornerUpLeft,
  CalendarX2,
  Lightbulb,
  ShieldCheck,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Clock3,
  Gauge,
  ListChecks,
  RefreshCw,
  Target,
  UserPlus,
  UserX,
  Users
} from 'lucide-react';
import MeResults from '../components/dashboard/MeResults.jsx';
import RecOverview from '../components/dashboard/RecOverview.jsx';
import GonOverview from '../components/dashboard/GonOverview.jsx';
import { useApi } from '../lib/api.js';
import { ROLE_LABELS } from '../lib/roles.js';
import { STAGE_LABELS } from '../lib/planStatus.js';
import { ProgressTrend } from '../components/dashboard/Charts.jsx';

const REVIEWER_ROLES = ['lga_supervisor', 'state_coordinator', 'gon_administrator'];

// Plan status colours. Approved, returned and rejected use the status
// colours (good, warning, critical); draft is neutral and "in review" is
// blue. Each one always appears with its label and count.
const STATUS_PARTS = [
  { key: 'draft', label: 'Draft', statuses: ['draft'], color: '#9fb3ad' },
  { key: 'review', label: 'In review', statuses: ['submitted', 'under_review'], color: '#2a78d6' },
  { key: 'returned', label: 'Returned', statuses: ['revision_required'], color: '#fab219' },
  { key: 'approved', label: 'Approved', statuses: ['approved'], color: '#0ca30c' },
  { key: 'rejected', label: 'Rejected', statuses: ['rejected'], color: '#d03b3b' }
];

const EVENT_LABELS = {
  'cqi.plan.submitted': 'Plan submitted for review',
  'cqi.approval.approve': 'Plan approved',
  'cqi.approval.request_revision': 'Plan returned for revision',
  'cqi.approval.reject': 'Plan rejected',
  'cqi.action.deleted': 'Activity deleted',
  'cqi.objective.deleted': 'Objective deleted',
  'cqi.smart_ai.reviewed': 'Objective checked with the SMART assistant',
  'cqi.template.created': 'Template created',
  'cqi.template.edited': 'Template edited',
  'cqi.template.published': 'Template published',
  'cqi.template.activated': 'Template switched on',
  'cqi.template.deactivated': 'Template switched off',
  registration_approved: 'Registration approved',
  registration_rejected: 'Registration rejected',
  registration_returned: 'Registration returned for clarification',
  registration_clarified: 'Registration clarified',
  user_suspended: 'User suspended',
  user_reactivated: 'User reactivated',
  email_changed: 'Email address changed',
  password_changed: 'Password changed',
  password_reset: 'Temporary password issued',
  redeployment_requested: 'Move requested',
  redeployment_released: 'Move released by the current state',
  redeployment_approved: 'Move approved',
  redeployment_applied: 'Move completed',
  redeployment_withdrawn: 'Move request withdrawn',
  facility_created: 'Facility added',
  facility_updated: 'Facility details updated',
  facility_closed: 'Facility marked closed',
  facility_reopened: 'Facility reopened',
  locations_imported: 'Facility list imported',
  grid3_loaded: 'GRID3 data loaded',
  state_created: 'State added',
  state_switched_on: 'State switched on',
  state_switched_off: 'State switched off'
};

function eventText(row) {
  if (row.event_code === 'progress.updated') {
    return `Progress updated to ${row.detail}%`;
  }
  const label = EVENT_LABELS[row.event_code]
    ?? row.event_code.replace(/^cqi\./, '').replace(/[._]/g, ' ').replace(/^./, (c) => c.toUpperCase());
  const by = row.detail && STAGE_LABELS[row.detail];
  if (row.event_code.startsWith('cqi.approval.') && by) return `${label} by the ${by}`;
  return label;
}

function timeAgo(value) {
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
  return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

const pct = (value) => (value == null ? '–' : `${value}%`);

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthName = (month) => `${MONTH_NAMES.at(Number(month.slice(5, 7)) - 1)} ${month.slice(0, 4)}`;

// The latest value in words above the chart, with the change from the month
// before, so the reader gets the point without reading the line.
function TrendHeadline({ rows }) {
  const last = rows.at(-1);
  const before = rows.length > 1 ? rows.at(-2) : null;
  const change = before && before.accepted_progress != null ? last.accepted_progress - before.accepted_progress : null;
  return (
    <p className="mb-2 flex flex-wrap items-baseline gap-x-2 text-sm text-[#4a6660]">
      <span className="text-2xl font-bold text-[#123f3a]">{last.accepted_progress}%</span>
      <span>at the end of {monthName(last.month)}</span>
      {change != null && (
        <span className={`font-semibold ${change > 0 ? 'text-[#06695f]' : change < 0 ? 'text-[#a3361f]' : 'text-[#4a6660]'}`}>
          {change > 0 ? `up ${change} points` : change < 0 ? `down ${-change} points` : 'no change'} from {MONTH_NAMES.at(Number(before.month.slice(5, 7)) - 1)}
        </span>
      )}
    </p>
  );
}

// ============================================
// SMALL PIECES
// ============================================

function Card({ title, subtitle, action, children, className = '' }) {
  return (
    <section className={`rounded-2xl border border-[#cddcd7] bg-white p-5 shadow-sm ${className}`}>
      {(title || action) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#123f3a]">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-[#4a6660]">{subtitle}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

function Select({ label, value, onChange, children, disabled, compact = false }) {
  const id = useId();
  return (
    <div className={`flex flex-col gap-1 ${compact ? '' : 'min-w-[140px] flex-1'}`}>
      <label htmlFor={id} className="text-xs font-medium text-[#4d6660]">{label}</label>
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className="rounded-lg border border-[#cfe0da] bg-white px-3 py-2 text-sm text-[#123f3a] outline-none focus:border-[#087f73] focus:ring-2 focus:ring-[#087f73]/20 disabled:bg-[#f4f8f6] disabled:text-[#5f7a74]"
      >
        {children}
      </select>
    </div>
  );
}

// Two tones: "urgent" for work that is already late (overdue activities),
// "task" for things waiting to be done (reviews, registrations, results).
// The label always says what it is, so colour only adds emphasis.
const TONES = {
  urgent: { card: 'border-[#f3c4bb] bg-[#fff4f1] hover:border-[#e59a8b]', icon: 'bg-[#fde3dd] text-[#a3361f]' },
  task: { card: 'border-[#a8d3c8] bg-[#f1f9f6] hover:border-[#6fb5a5]', icon: 'bg-[#dcefe9] text-[#06695f]' }
};

function AttentionCard({ icon: Icon, count, label, note, to, tone = 'task' }) {
  const clear = !count;
  const look = TONES[tone] ?? TONES.task;
  return (
    <Link
      to={to}
      className={`group flex items-start gap-3 rounded-2xl border p-4 transition ${
        clear ? 'border-[#cddcd7] bg-white hover:border-[#b9d6cc]' : look.card
      }`}
    >
      <div className={`rounded-xl p-2.5 ${clear ? 'bg-[#eaf5f0] text-[#087f73]' : look.icon}`}>
        {clear ? <CheckCircle2 size={20} /> : <Icon size={20} />}
      </div>
      <div className="min-w-0">
        <p className="text-2xl font-bold leading-none text-[#123f3a]">{count ?? 0}</p>
        <p className="mt-1.5 text-sm font-medium text-[#24443e]">{label}</p>
        <p className="mt-0.5 text-xs text-[#4a6660]">{clear ? 'Nothing waiting' : note}</p>
      </div>
    </Link>
  );
}

function KpiTile({ icon: Icon, label, value, note, children }) {
  return (
    <div className="rounded-2xl border border-[#cddcd7] bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-[#4a6660]">{label}</p>
        <div className="rounded-lg bg-[#eaf5f0] p-2 text-[#087f73]"><Icon size={18} /></div>
      </div>
      <p className="mt-3 text-3xl font-bold text-[#123f3a]">{value}</p>
      {children}
      {note && <p className="mt-1.5 text-xs text-[#4a6660]">{note}</p>}
    </div>
  );
}

function quarterNote(thisQuarter, lastQuarter) {
  if (thisQuarter == null) return null;
  return `${thisQuarter} started this quarter, ${lastQuarter ?? 0} last quarter`;
}

// Validated and self-reported shares of the average, side by side, with a
// small gap between them. Each part is named right under the bar, in a
// readable size, with its colour swatch.
function ProgressSplit({ validated = 0, selfReported = 0 }) {
  return (
    <div className="mt-3">
      <div className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-[#edf2f0]" aria-hidden="true">
        {validated > 0 && <div className="h-full rounded-l-full bg-[#087f73]" style={{ width: `${validated}%` }} />}
        {selfReported > 0 && <div className="h-full bg-[#7cc4b6]" style={{ width: `${selfReported}%` }} />}
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-2 text-sm">
        <div className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[#087f73]" aria-hidden="true" />
          <dt className="text-[#4a6660]">Validated</dt><dd className="ml-auto font-semibold text-[#123f3a]">{validated}%</dd>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[#7cc4b6]" aria-hidden="true" />
          <dt className="text-[#4a6660]">Self-reported</dt><dd className="ml-auto font-semibold text-[#123f3a]">{selfReported}%</dd>
        </div>
      </dl>
    </div>
  );
}

// "7 of 286 facilities (2%) have a CQI plan", with a thin bar, so the
// coverage gap is seen at once.
function Coverage({ part, whole, what }) {
  const share = whole ? Math.round((part / whole) * 100) : 0;
  return (
    <div className="mt-3">
      <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#edf2f0]" aria-hidden="true">
        <div className="h-full rounded-full bg-[#087f73]" style={{ width: `${part && share < 1 ? 1 : share}%` }} />
      </div>
      <p className="mt-2 text-sm text-[#4a6660]">
        <span className="font-semibold text-[#123f3a]">{part} of {whole}</span> ({whole && part && share < 1 ? 'under 1' : share}%) {what}
      </p>
    </div>
  );
}

// The approval route left to right: Draft, then each review stage that has
// plans (or the default chain's three when none do), then Approved. Each
// stage's bar is sized against the busiest stage, so where plans are piling
// up shows at a glance; empty stages fade back. Returned plans are not a step
// on the route: they go back to the Focal Person, so they sit under the route
// as a loop back to Draft.
// The review stages are the steps of the approval chains in view, set per
// state on System setup › Approval chains. With no chain in view, plans in
// review are shown as one stage.
function Pipeline({ statusCounts, stages, chains }) {
  const reviewStages = stages.length
    ? stages
    : [{ role_code: 'review', step_name: 'In review', plans: statusCounts.review ?? 0 }];
  const route = [
    { key: 'draft', label: 'Draft', plans: statusCounts.draft ?? 0 },
    ...reviewStages.map((step) => ({
      key: step.role_code,
      label: step.step_name || step.role_name || step.role_code,
      plans: step.plans,
      late: step.over_limit,
      wait: step.longest_wait_days,
      due: step.due_days
    })),
    { key: 'approved', label: 'Approved', plans: statusCounts.approved ?? 0 }
  ];
  const returned = { key: 'returned', label: 'Returned', plans: statusCounts.returned ?? 0 };
  const cells = [...route, returned];
  const most = Math.max(1, ...cells.map((c) => c.plans));

  return (
    <div>
      <ol className="flex flex-col gap-2 lg:flex-row lg:items-stretch lg:gap-0" aria-label="Approval route">
        {route.map((c, index) => {
          const empty = c.plans === 0;
          const last = index === route.length - 1;
          return (
            <li key={c.key} className="flex flex-col lg:flex-1 lg:flex-row lg:items-center">
              <div className={`flex-1 rounded-xl border px-3 py-3 transition ${
                c.late ? 'border-[#f3c4bb] bg-[#fff4f1]'
                  : last && !empty ? 'border-[#9fd0c5] bg-[#eef8f4]'
                    : empty ? 'border-[#e0e9e6] bg-[#fafcfb]' : 'border-[#cddcd7] bg-white'
              }`}>
                <p className={`text-xs font-semibold ${empty ? 'text-[#6b8580]' : 'text-[#2e4a44]'}`}>{c.label}</p>
                <p className={`mt-1 text-2xl font-bold ${empty ? 'text-[#9fb3ad]' : 'text-[#123f3a]'}`}>{c.plans}</p>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#edf2f0]" aria-hidden="true">
                  {!empty && <div className={`h-full rounded-full ${last ? 'bg-[#0b8a3a]' : 'bg-[#087f73]'}`} style={{ width: `${Math.max(6, (c.plans / most) * 100)}%` }} />}
                </div>
                {c.late > 0 ? (
                  <p className="mt-1.5 flex items-center gap-1 text-xs font-semibold text-[#a3361f]">
                    <Clock3 size={12} /> {c.late} past {c.due} days
                  </p>
                ) : c.wait != null && c.plans > 0 ? (
                  <p className="mt-1.5 text-xs text-[#4a6660]">Longest wait {c.wait} d</p>
                ) : (
                  <p className="mt-1.5 text-xs text-transparent" aria-hidden="true">-</p>
                )}
              </div>
              {!last && (
                <span className="flex justify-center py-0.5 text-[#9fb3ad] lg:px-1 lg:py-0" aria-hidden="true">
                  <ChevronRight size={20} className="rotate-90 lg:rotate-0" />
                </span>
              )}
            </li>
          );
        })}
      </ol>
      {chains && (chains.states > 1 || chains.states_with_chain < chains.states || !stages.length) && (
        <p className="mt-3 text-xs text-[#4a6660]">
          {!stages.length
            ? 'No approval chain is set for the states in view yet. A Super Administrator or State CQI Coordinator sets it on System setup › Approval chains.'
            : [
                chains.states > 1 && `These steps come from the approval chains of ${chains.states} states, which can differ. Pick a state to see its own chain.`,
                chains.states_with_chain < chains.states && `${chains.states - chains.states_with_chain} of them ${chains.states - chains.states_with_chain === 1 ? 'has' : 'have'} no approval chain yet.`
              ].filter(Boolean).join(' ')}
        </p>
      )}
      <div className={`mt-3 flex items-center gap-2 rounded-xl border border-dashed px-3 py-2 text-sm ${
        returned.plans ? 'border-[#e3a857] bg-[#fff8ec] text-[#6b3a06]' : 'border-[#d5e2de] text-[#4a6660]'
      }`}>
        <CornerUpLeft size={16} aria-hidden="true" />
        <span>
          <span className="font-semibold">{returned.plans}</span> returned to the Focal Person for changes
          {returned.plans ? ', back at Draft until resubmitted' : ''}
        </span>
      </div>
    </div>
  );
}

function Ranking({ rows, levelName, onPick }) {
  const [view, setView] = useState('top');
  const ranked = rows.filter((row) => row.progress != null);
  const noActivities = rows.filter((row) => row.progress == null && row.plans > 0).length;
  const noPlans = rows.filter((row) => !row.plans).map((row) => row.name).sort((a, b) => a.localeCompare(b));
  const sorted = [...ranked].sort((a, b) =>
    view === 'top' ? b.progress - a.progress || a.name.localeCompare(b.name)
      : a.progress - b.progress || a.name.localeCompare(b.name));
  const split = ranked.length > 5;
  const shown = split ? sorted.slice(0, 5) : sorted;

  return (
    <Card
      title={split ? `${view === 'top' ? 'Top' : 'Bottom'} 5 ${levelName.plural}` : `${levelName.title} ranking`}
      subtitle="By average activity progress. Click a row to look closer."
      action={split && (
        <div className="flex rounded-lg border border-[#cfe0da] p-0.5 text-xs font-semibold" role="group" aria-label="Ranking view">
          {['top', 'bottom'].map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={view === id}
              onClick={() => setView(id)}
              className={`rounded-md px-3 py-1 ${view === id ? 'bg-[#087f73] text-white' : 'text-[#4d6660] hover:bg-[#eaf5f0]'}`}
            >
              {id === 'top' ? 'Top 5' : 'Bottom 5'}
            </button>
          ))}
        </div>
      )}
    >
      {shown.length === 0 ? (
        <p className="py-6 text-center text-sm text-[#4a6660]">No activities yet, so nothing to rank.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-[#4a6660]">
              <th className="w-8 pb-2 font-medium">#</th>
              <th className="pb-2 font-medium">{levelName.title}</th>
              <th className="pb-2 text-right font-medium">Plans</th>
              <th className="w-[40%] pb-2 pl-4 font-medium">Progress</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row, index) => (
              <tr
                key={row.id}
                onClick={onPick ? () => onPick(row) : undefined}
                className={`border-t border-[#eef4f2] ${onPick ? 'cursor-pointer hover:bg-[#f4f9f7]' : ''}`}
              >
                <td className="py-2.5 text-[#5f7a74]">{index + 1}</td>
                <td className="py-2.5">
                  <p className="font-medium text-[#123f3a]">{row.name}</p>
                  {row.sub && <p className="text-xs text-[#4a6660]">{row.sub}</p>}
                </td>
                <td className="py-2.5 text-right text-[#4d6660]">{row.plans}</td>
                <td className="py-2.5 pl-4">
                  <div className="flex items-center gap-2">
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#edf2f0]">
                      <div className="h-full rounded-full bg-[#087f73]" style={{ width: `${row.progress}%` }} />
                    </div>
                    <span className="w-10 text-right text-xs font-semibold text-[#123f3a]">{row.progress}%</span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {noActivities > 0 && (
        <p className="mt-3 text-sm text-[#4a6660]">
          {noActivities} {noActivities === 1 ? levelName.single : levelName.plural} with plans but no activities yet.
        </p>
      )}
      {noPlans.length > 0 && (
        <div className="mt-3 rounded-xl border border-[#f1d6a4] bg-[#fff8ec] px-3 py-2.5 text-sm text-[#6b3a06]">
          <p className="font-semibold">
            {noPlans.length} {noPlans.length === 1 ? levelName.single : levelName.plural} with no CQI plan yet
          </p>
          <p className="mt-0.5">
            {noPlans.slice(0, 12).join(', ')}{noPlans.length > 12 ? `, and ${noPlans.length - 12} more` : ''}
          </p>
        </div>
      )}
    </Card>
  );
}

// ============================================
// PAGE
// ============================================

export default function Dashboard({
  user,
  token,
  roles = [],
  onSessionExpired
}) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const request = useApi(token, onSessionExpired);

  const filters = {
    state: params.get('state') ?? '',
    lga: params.get('lga') ?? '',
    facility: params.get('facility') ?? '',
    year: params.get('year') ?? '',
    quarter: params.get('quarter') ?? ''
  };

  const query = new URLSearchParams();
  if (filters.state) query.set('state_id', filters.state);
  if (filters.lga) query.set('lga_id', filters.lga);
  if (filters.facility) query.set('facility_id', filters.facility);
  if (filters.year) query.set('year', filters.year);
  if (filters.year && filters.quarter) query.set('quarter', filters.quarter);

  const [reloads, setReloads] = useState(0);
  const key = `${query.toString()}#${reloads}`;
  const [result, setResult] = useState({ key: null, data: null, error: '' });
  const [options, setOptions] = useState(null);
  const [range, setRange] = useState(12);

  useEffect(() => {
    const controller = new AbortController();
    const qs = key.split('#')[0];
    request(`/dashboard/summary${qs ? `?${qs}` : ''}`, { signal: controller.signal })
      .then((data) => {
        setResult({ key, data, error: '' });
        if (data?.options) setOptions(data.options);
      })
      .catch((error) => {
        if (error.name === 'AbortError') return;
        setResult((old) => ({ key, data: old.data, error: error.message || 'Could not load the dashboard.' }));
      });
    return () => controller.abort();
  }, [key, request]);

  const loading = result.key !== key;
  const data = result.data;

  const setFilter = useCallback((changes) => {
    setParams((old) => {
      const next = new URLSearchParams(old);
      for (const [name, value] of Object.entries(changes)) {
        if (value) next.set(name, value);
        else next.delete(name);
      }
      return next;
    }, { replace: true });
  }, [setParams]);

  const roleCodes = roles.map((role) => role.roleCode);
  const isReviewer = roleCodes.some((code) => REVIEWER_ROLES.includes(code));
  const isFocal = roleCodes.includes('facility_focal');
  const isMe = roleCodes.includes('me_officer');
  const isGon = roleCodes.includes('gon_administrator');
  const isOversight = roleCodes.some((code) => ['super_admin', 'national_admin', 'state_admin'].includes(code));
  // Board 16: LGA Supervisors and State CQI Coordinators see which facilities
  // have had no CQI meeting that counts this period (each state's own choice).
  const watchesMeetings = roleCodes.some((code) => ['lga_supervisor', 'state_coordinator'].includes(code))
    && roles.some((role) => role.scopeType !== 'facility');
  const [meetingState, setMeetingState] = useState(null);
  useEffect(() => {
    if (!watchesMeetings) return undefined;
    let active = true;
    request('/meetings/facilities')
      .then((rows) => { if (active) setMeetingState(Array.isArray(rows) ? rows : []); })
      .catch(() => { if (active) setMeetingState(null); });
    return () => { active = false; };
  }, [request, watchesMeetings, reloads]);

  const stateOptions = options?.states ?? [];
  const lgaOptions = (options?.lgas ?? []).filter((lga) => !filters.state || lga.state_id === filters.state);
  const lgaIds = new Set(lgaOptions.map((lga) => lga.id));
  const facilityOptions = (options?.facilities ?? []).filter((f) =>
    filters.lga ? f.lga_id === filters.lga : lgaIds.has(f.lga_id));

  const statusCounts = useMemo(() => {
    const counts = {};
    for (const row of data?.plan_status ?? []) {
      const part = STATUS_PARTS.find((p) => p.statuses.includes(row.status));
      if (part) counts[part.key] = (counts[part.key] ?? 0) + row.plans;
    }
    return counts;
  }, [data]);

  // Rank the level below the current filter.
  const ranking = useMemo(() => {
    if (!data || filters.facility) return null;
    if (filters.lga) {
      return {
        level: { title: 'Facility', single: 'facility', plural: 'facilities' },
        rows: data.facilities.map((f) => ({
          id: f.facility_id, name: f.facility_name, plans: f.plans, progress: f.accepted_progress
        })),
        pick: (row) => setFilter({ facility: row.id })
      };
    }
    if (filters.state || (options?.states?.length ?? 0) <= 1) {
      if ((options?.lgas?.length ?? 0) <= 1) {
        return {
          level: { title: 'Facility', single: 'facility', plural: 'facilities' },
          rows: data.facilities.map((f) => ({
            id: f.facility_id, name: f.facility_name, plans: f.plans, progress: f.accepted_progress
          })),
          pick: (row) => setFilter({ facility: row.id })
        };
      }
      return {
        level: { title: 'LGA', single: 'LGA', plural: 'LGAs' },
        rows: data.by_lga.map((l) => ({
          id: l.lga_id, name: l.lga_name, sub: filters.state ? null : l.state_name,
          plans: l.plans, progress: l.accepted_progress, state: l.state_id
        })),
        pick: (row) => setFilter({ state: row.state, lga: row.id, facility: '' })
      };
    }
    return {
      level: { title: 'State', single: 'state', plural: 'states' },
      rows: data.by_state.map((s) => ({
        id: s.state_id, name: s.state_name, plans: s.plans, progress: s.accepted_progress
      })),
      pick: (row) => setFilter({ state: row.id, lga: '', facility: '' })
    };
  }, [data, filters.facility, filters.lga, filters.state, options, setFilter]);

  // The trend starts at the first month that had any activities, so a new
  // system does not show a long empty line before its first report.
  const trendRows = data?.trend ?? [];
  const firstWithData = trendRows.findIndex((row) => row.actions > 0 && row.accepted_progress != null);
  const fromFirst = firstWithData < 0 ? [] : trendRows.slice(firstWithData);
  const trend = filters.year ? fromFirst : fromFirst.slice(-range);

  const attention = data?.attention ?? {};
  const cards = [];
  // Reviewers of the default chain, and anyone a state's own chain has made a reviewer.
  if (isReviewer || attention.plans_awaiting_my_review > 0) {
    cards.push({ icon: ClipboardCheck, count: attention.plans_awaiting_my_review, label: 'Plans waiting for your review', note: 'Open the plans list to review them', to: '/plans' });
  }
  if (isFocal) {
    cards.push({ icon: ListChecks, count: attention.pending_validations, label: 'Progress reports to validate', note: 'Reported by your team', to: '/plans' });
  }
  if (isMe) {
    cards.push({
      icon: ShieldCheck,
      count: attention.results_to_verify ?? 0,
      label: 'Results to verify',
      note: 'Recorded by facilities in your area',
      to: '/verification'
    });
  }
  if (attention.recommendations_for_me > 0 || isFocal || isReviewer) {
    cards.push({
      icon: Lightbulb,
      count: attention.recommendations_for_me ?? 0,
      label: 'Recommendations for you',
      note: 'Advice from the supervisory team, still open',
      to: '/recommendations?view=for_me'
    });
  }
  if (attention.recommendations_made_open > 0) {
    cards.push({
      icon: Lightbulb,
      count: attention.recommendations_made_open,
      label: 'Your recommendations still open',
      note: 'Not yet marked addressed',
      to: '/recommendations?view=mine'
    });
  }
  if (watchesMeetings && meetingState) {
    // Only facilities with an active CQI plan are expected to meet.
    const missing = meetingState.filter((f) => f.expected && !f.met_this_period);
    const kinds = new Set(meetingState.map((f) => f.meeting_frequency));
    const period = kinds.size === 1 && kinds.has('monthly') ? 'this month' : kinds.size === 1 ? 'this quarter' : 'this period';
    cards.push({
      icon: CalendarX2,
      count: missing.length,
      label: `Facilities with no CQI meeting ${period}`,
      note: missing.length ? `${missing.slice(0, 2).map((f) => f.name).join(', ')}${missing.length > 2 ? ` and ${missing.length - 2} more` : ''}` : '',
      to: '/plans?view=meetings',
      tone: 'urgent'
    });
  }
  cards.push({ icon: AlertTriangle, count: attention.overdue_actions, label: 'Overdue activities', note: 'Past their due date and not completed', to: '/plans', tone: 'urgent' });
  if (attention.pending_registrations != null) {
    cards.push({
      icon: UserPlus,
      count: attention.pending_registrations,
      label: 'Registrations waiting',
      note: attention.oldest_pending_registration ? `Oldest sent ${timeAgo(attention.oldest_pending_registration)}` : 'Waiting for approval',
      to: '/users?tab=pending'
    });
  }
  if (attention.users_without_role != null) {
    cards.push({ icon: UserX, count: attention.users_without_role, label: 'Users with no role', note: 'They cannot see any plans yet', to: '/users' });
  }
  const waiting = cards.filter((card) => card.count > 0).length;

  const kpis = data?.kpis;
  const quarters = data?.quarters;
  const firstName = (user?.fullName ?? '').split(' ')[0];
  const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const filtered = Boolean(filters.state || filters.lga || filters.facility || filters.year);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Welcome */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-[#4a6660]">{today}</p>
          <h1 className="mt-1 text-2xl font-bold text-[#123f3a]">{greeting()}{firstName ? `, ${firstName}` : ''}</h1>
          <div className="mt-2 flex flex-wrap gap-2">
            {roles.map((role, index) => (
              <span key={`${role.roleCode}-${index}`} className="rounded-full bg-[#eaf5f0] px-3 py-1 text-xs font-medium text-[#087f73]">
                {ROLE_LABELS[role.roleCode] ?? role.roleCode}
                {role.scopeType !== 'national' && (role.facilityName || role.lgaName || role.stateName)
                  ? ` · ${role.facilityName || role.lgaName || role.stateName}` : ''}
              </span>
            ))}
          </div>
        </div>
        {data && (
          <p className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium ${
            waiting ? 'bg-[#fff1d6] text-[#8a4b08]' : 'bg-[#eaf5f0] text-[#087f73]'
          }`}>
            {waiting ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
            {waiting ? `${waiting} ${waiting === 1 ? 'item needs' : 'items need'} your attention` : 'Nothing needs your attention'}
          </p>
        )}
      </header>

      {/* Filters */}
      <section className="rounded-2xl border border-[#cddcd7] bg-white p-4 shadow-sm" aria-label="Filters">
        <div className="flex flex-wrap items-end gap-3">
          {stateOptions.length > 1 && (
            <Select label="State" value={filters.state} onChange={(v) => setFilter({ state: v, lga: '', facility: '' })}>
              <option value="">All states</option>
              {stateOptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          )}
          {(options?.lgas?.length ?? 0) > 1 && (
            <Select label="LGA" value={filters.lga} onChange={(v) => setFilter({ lga: v, facility: '' })}>
              <option value="">All LGAs</option>
              {lgaOptions.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </Select>
          )}
          {(options?.facilities?.length ?? 0) > 1 && (
            <Select label="Facility" value={filters.facility} onChange={(v) => setFilter({ facility: v })}>
              <option value="">All facilities</option>
              {facilityOptions.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </Select>
          )}
          <Select label="Year" value={filters.year} onChange={(v) => setFilter({ year: v, quarter: v ? filters.quarter : '' })}>
            <option value="">All years</option>
            {(options?.years ?? [new Date().getFullYear()]).map((y) => <option key={y} value={y}>{y}</option>)}
          </Select>
          <Select label="Quarter" value={filters.quarter} disabled={!filters.year} onChange={(v) => setFilter({ quarter: v })}>
            <option value="">{filters.year ? 'Whole year' : 'Pick a year first'}</option>
            {[1, 2, 3, 4].map((q) => <option key={q} value={q}>Q{q} (plans started then)</option>)}
          </Select>
          <div className="flex items-center gap-3 pb-0.5">
            {filtered && (
              <button type="button" onClick={() => setParams({}, { replace: true })} className="text-sm font-medium text-[#087f73] hover:underline">
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={() => setReloads((n) => n + 1)}
              className="flex items-center gap-2 rounded-lg border border-[#cfe0da] px-3 py-2 text-sm font-medium text-[#24443e] hover:bg-[#f4f9f7]"
            >
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Refresh
            </button>
          </div>
        </div>
        {data && (
          <p className="mt-2 text-xs text-[#5f7a74]">
            Last updated {new Date(data.generated_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
            {filters.year ? '. Year and quarter count plans by the date they were started.' : ''}
          </p>
        )}
      </section>

      {result.error && (
        <p role="alert" className="rounded-xl border border-[#f3c4bb] bg-[#fde8e4] px-4 py-3 text-sm text-[#8f2b1c]">
          {result.error}
        </p>
      )}

      {!data && !result.error && (
        <p className="py-16 text-center text-sm text-[#4a6660]">Loading your dashboard…</p>
      )}

      {data && (
        <div className={`space-y-6 transition-opacity ${loading ? 'opacity-60' : ''}`}>
          {/* Needs attention */}
          <section aria-label="Needs your attention">
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-[#4a6660]">Needs your attention</h2>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {cards.map((card) => <AttentionCard key={card.label} {...card} />)}
            </div>
          </section>

          {/* KPI tiles */}
          <section aria-label="Key figures" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
            <KpiTile icon={Building2} label="Facilities" value={kpis.facilities_in_scope}>
              <Coverage part={kpis.facilities_with_plans} whole={kpis.facilities_in_scope} what="have a CQI plan" />
            </KpiTile>
            <KpiTile
              icon={ClipboardList}
              label="CQI plans"
              value={kpis.plans}
              note={quarterNote(quarters?.plans_this, quarters?.plans_last)}
            />
            <KpiTile
              icon={Target}
              label="SMART objectives"
              value={kpis.objectives}
              note={kpis.plans_without_objectives ? `${kpis.plans_without_objectives} plans have none yet` : 'Every plan has at least one'}
            />
            <KpiTile
              icon={ListChecks}
              label="Activities"
              value={kpis.actions}
              note={quarterNote(quarters?.actions_this, quarters?.actions_last)}
            />
            <KpiTile icon={Gauge} label="Average progress" value={pct(kpis.accepted_progress)}>
              <ProgressSplit validated={kpis.validated_progress ?? 0} selfReported={kpis.self_reported_progress ?? 0} />
            </KpiTile>
            <KpiTile
              icon={BadgeCheck}
              label="Approved plans"
              value={statusCounts.approved ?? 0}
              note={kpis.plans ? `${Math.round(((statusCounts.approved ?? 0) / kpis.plans) * 100)}% of all plans; being carried out or completed` : 'No plans yet'}
            />
          </section>

          {isGon && (
            <GonOverview request={request} stateId={filters.state} lgaId={filters.lga} facilityId={filters.facility} year={filters.year} quarter={filters.quarter} />
          )}

          {isMe && <MeResults request={request} stateId={filters.state} lgaId={filters.lga} />}

          {isOversight && <RecOverview request={request} stateId={filters.state} lgaId={filters.lga} />}

          {/* Approval pipeline */}
          <Card title="Approval pipeline" subtitle="Where plans are now, step by step through the approval chain. Each step has a set number of days.">
            <Pipeline statusCounts={statusCounts} stages={data.pipeline} chains={data.pipeline_chains} />
            {statusCounts.rejected > 0 && (
              <p className="mt-3 text-xs text-[#4a6660]">{statusCounts.rejected} rejected {statusCounts.rejected === 1 ? 'plan is' : 'plans are'} not shown above.</p>
            )}
          </Card>

          {/* Progress trend, full width */}
          <Card
            title="Average activity progress"
            subtitle="At the end of each month, across all activities. No report yet counts as 0%."
            action={!filters.year && trend.length > 6 && (
              <Select compact label="Range" value={String(range)} onChange={(v) => setRange(Number(v))}>
                <option value="6">Last 6 months</option>
                <option value="12">Last 12 months</option>
              </Select>
            )}
          >
            {trend.length ? (
              <>
                <TrendHeadline rows={trend} />
                {trend.length > 1 && <ProgressTrend data={trend} />}
                {trend.length < 3 && (
                  <p className="mt-2 text-sm text-[#4a6660]">
                    {trend.length === 1
                      ? `Activities started in ${monthName(trend[0].month)}. The line appears once a second month is reported.`
                      : `The line starts in ${monthName(trend[0].month)}, the first month with activities. It fills in as more months are reported.`}
                  </p>
                )}
              </>
            ) : <p className="py-16 text-center text-sm text-[#4a6660]">No activities in this period yet.</p>}
          </Card>

          {/* Ranking and activity */}
          <div className="grid gap-6 lg:grid-cols-2">
            {ranking && ranking.rows.length > 0 && !(ranking.level.title === 'Facility' && ranking.rows.length < 2)
              ? <Ranking key={ranking.level.title} rows={ranking.rows} levelName={ranking.level} onPick={ranking.pick} />
              : (
                <Card title="Your facility" subtitle="Plans and progress at a glance">
                  {data.facilities.length ? data.facilities.map((f) => (
                    <div key={f.facility_id} className="flex items-center justify-between border-t border-[#eef4f2] py-2.5 text-sm first:border-t-0">
                      <span className="font-medium text-[#123f3a]">{f.facility_name}</span>
                      <span className="text-[#4d6660]">{f.plans} {f.plans === 1 ? 'plan' : 'plans'} · {pct(f.accepted_progress)}</span>
                    </div>
                  )) : <p className="py-6 text-center text-sm text-[#4a6660]">No plans yet.</p>}
                </Card>
              )}

            <Card title="Recent activity" subtitle="The latest changes you are allowed to see">
              {data.recent_activity.length ? (
                <ul className="divide-y divide-[#eef4f2]">
                  {data.recent_activity.map((row, index) => (
                    <li key={`${row.created_at}-${index}`} className="flex items-start justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="text-sm text-[#123f3a]">{eventText(row)}</p>
                        <p className="text-xs text-[#4a6660]">
                          {row.actor_name ?? 'System'}
                          {row.reference && <span className="ml-1.5 whitespace-nowrap font-mono text-[#4d6660]">· {row.reference}</span>}
                        </p>
                      </div>
                      <span className="shrink-0 text-xs text-[#5f7a74]">{timeAgo(row.created_at)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="py-6 text-center text-sm text-[#4a6660]">Nothing yet.</p>
              )}
            </Card>
          </div>

          {/* User management summary */}
          {data.users_by_role && (
            <Card
              title="Users"
              subtitle="Active users by role"
              action={<button type="button" onClick={() => navigate('/users')} className="text-sm font-medium text-[#087f73] hover:underline">Open Users</button>}
            >
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {data.users_by_role.map((row) => (
                  <div key={row.role_code} className="flex items-center justify-between rounded-xl bg-[#f8fbfa] px-3 py-2.5">
                    <span className="flex items-center gap-2 text-sm text-[#24443e]"><Users size={15} className="text-[#087f73]" />{row.role_name}</span>
                    <span className="text-sm font-semibold text-[#123f3a]">{row.users}</span>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-xs text-[#4a6660]">
                {data.suspended_users ? `${data.suspended_users} suspended. ` : 'No suspended accounts. '}
                {attention.users_without_role ? `${attention.users_without_role} without a role.` : ''}
              </p>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
