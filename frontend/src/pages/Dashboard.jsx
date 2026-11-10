import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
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
import { useApi } from '../lib/api.js';
import { STAGE_LABELS } from '../lib/planStatus.js';
import { ProgressTrend, StatusDonut } from '../components/dashboard/Charts.jsx';

const ROLE_NAMES = {
  super_admin: 'Super Administrator',
  national_admin: 'National Administrator',
  gon_administrator: 'GON Administrator',
  state_admin: 'State Administrator',
  state_coordinator: 'State CQI Coordinator',
  lga_supervisor: 'LGA CQI Supervisor',
  facility_focal: 'Facility CQI Focal Person',
  facility_team_member: 'Facility CQI Team Member',
  me_officer: 'M&E Officer'
};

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

const STAGES = [
  { key: 'draft', label: 'Draft' },
  { key: 'returned', label: 'Returned' },
  { key: 'lga_supervisor', label: 'LGA review' },
  { key: 'state_coordinator', label: 'State review' },
  { key: 'gon_administrator', label: 'GON review' },
  { key: 'approved', label: 'Approved' }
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

// ============================================
// SMALL PIECES
// ============================================

function Card({ title, subtitle, action, children, className = '' }) {
  return (
    <section className={`rounded-2xl border border-[#dce9e4] bg-white p-5 shadow-sm ${className}`}>
      {(title || action) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#123f3a]">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-[#65857e]">{subtitle}</p>}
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
        className="rounded-lg border border-[#cfe0da] bg-white px-3 py-2 text-sm text-[#123f3a] outline-none focus:border-[#087f73] focus:ring-2 focus:ring-[#087f73]/20 disabled:bg-[#f4f8f6] disabled:text-[#8aa39c]"
      >
        {children}
      </select>
    </div>
  );
}

function AttentionCard({ icon: Icon, count, label, note, to }) {
  const clear = !count;
  return (
    <Link
      to={to}
      className={`group flex items-start gap-3 rounded-2xl border p-4 transition ${
        clear
          ? 'border-[#dce9e4] bg-white hover:border-[#b9d6cc]'
          : 'border-[#f1d6a4] bg-[#fffaf0] hover:border-[#e2b866]'
      }`}
    >
      <div className={`rounded-xl p-2.5 ${clear ? 'bg-[#eaf5f0] text-[#087f73]' : 'bg-[#fff1d6] text-[#8a4b08]'}`}>
        {clear ? <CheckCircle2 size={20} /> : <Icon size={20} />}
      </div>
      <div className="min-w-0">
        <p className="text-2xl font-bold leading-none text-[#123f3a]">{count ?? 0}</p>
        <p className="mt-1.5 text-sm font-medium text-[#24443e]">{label}</p>
        <p className="mt-0.5 text-xs text-[#65857e]">{clear ? 'Nothing waiting' : note}</p>
      </div>
    </Link>
  );
}

function KpiTile({ icon: Icon, label, value, note, children }) {
  return (
    <div className="rounded-2xl border border-[#dce9e4] bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-[#65857e]">{label}</p>
        <div className="rounded-lg bg-[#eaf5f0] p-2 text-[#087f73]"><Icon size={18} /></div>
      </div>
      <p className="mt-3 text-3xl font-bold text-[#123f3a]">{value}</p>
      {children}
      {note && <p className="mt-1.5 text-xs text-[#65857e]">{note}</p>}
    </div>
  );
}

function quarterNote(thisQuarter, lastQuarter) {
  if (thisQuarter == null) return null;
  return `${thisQuarter} started this quarter, ${lastQuarter ?? 0} last quarter`;
}

// Validated and self-reported shares of the average, side by side, with a
// small gap between them. The text under the bar names both parts.
function ProgressSplit({ validated = 0, selfReported = 0 }) {
  return (
    <div className="mt-3">
      <div className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-[#edf2f0]" aria-hidden="true">
        {validated > 0 && <div className="h-full rounded-l-full bg-[#087f73]" style={{ width: `${validated}%` }} />}
        {selfReported > 0 && <div className="h-full bg-[#7cc4b6]" style={{ width: `${selfReported}%` }} />}
      </div>
      <p className="mt-1.5 flex flex-wrap gap-x-3 text-xs text-[#65857e]">
        <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-[#087f73]" />Validated {validated}%</span>
        <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-[#7cc4b6]" />Self-reported {selfReported}%</span>
      </p>
    </div>
  );
}

function Pipeline({ statusCounts, stages }) {
  const byRole = Object.fromEntries(stages.map((row) => [row.role_code, row]));
  const cells = STAGES.map((stage) => {
    const step = byRole[stage.key];
    if (step) return { ...stage, plans: step.plans, late: step.over_limit, wait: step.longest_wait_days, due: step.due_days };
    return { ...stage, plans: statusCounts[stage.key] ?? 0 };
  });

  return (
    <ol className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
      {cells.map((cell, index) => (
        <li
          key={cell.key}
          className={`relative rounded-xl border px-3 py-3 ${
            cell.late ? 'border-[#f1d6a4] bg-[#fffaf0]' : 'border-[#dce9e4] bg-[#f8fbfa]'
          }`}
        >
          <p className="text-xs font-medium text-[#65857e]">
            <span className="mr-1 text-[#9fb3ad]">{index + 1}</span>{cell.label}
          </p>
          <p className="mt-1 text-2xl font-bold text-[#123f3a]">{cell.plans}</p>
          {cell.late > 0 ? (
            <p className="mt-0.5 flex items-center gap-1 text-xs font-medium text-[#8a4b08]">
              <Clock3 size={12} /> {cell.late} past {cell.due} days
            </p>
          ) : cell.wait != null && cell.plans > 0 ? (
            <p className="mt-0.5 text-xs text-[#65857e]">Longest wait {cell.wait} d</p>
          ) : (
            <p className="mt-0.5 text-xs text-transparent">-</p>
          )}
        </li>
      ))}
    </ol>
  );
}

function Ranking({ rows, levelName, onPick }) {
  const [view, setView] = useState('top');
  const ranked = rows.filter((row) => row.progress != null);
  const unranked = rows.length - ranked.length;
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
        <p className="py-6 text-center text-sm text-[#65857e]">No activities yet, so nothing to rank.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-[#65857e]">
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
                <td className="py-2.5 text-[#8aa39c]">{index + 1}</td>
                <td className="py-2.5">
                  <p className="font-medium text-[#123f3a]">{row.name}</p>
                  {row.sub && <p className="text-xs text-[#65857e]">{row.sub}</p>}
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
      {unranked > 0 && (
        <p className="mt-3 text-xs text-[#65857e]">
          {unranked} {unranked === 1 ? levelName.single : levelName.plural} with plans but no activities yet.
        </p>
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
  const isOversight = roleCodes.some((code) => ['super_admin', 'national_admin', 'state_admin'].includes(code));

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

  const donut = STATUS_PARTS
    .filter((part) => statusCounts[part.key])
    .map((part) => ({ ...part, plans: statusCounts[part.key] }));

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

  const trendRows = data?.trend ?? [];
  const trend = filters.year ? trendRows : trendRows.slice(-range);

  const attention = data?.attention ?? {};
  const cards = [];
  if (isReviewer) {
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
  cards.push({ icon: AlertTriangle, count: attention.overdue_actions, label: 'Overdue activities', note: 'Past their due date and not completed', to: '/plans' });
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
          <p className="text-sm text-[#65857e]">{today}</p>
          <h1 className="mt-1 text-2xl font-bold text-[#123f3a]">{greeting()}{firstName ? `, ${firstName}` : ''}</h1>
          <div className="mt-2 flex flex-wrap gap-2">
            {roles.map((role, index) => (
              <span key={`${role.roleCode}-${index}`} className="rounded-full bg-[#eaf5f0] px-3 py-1 text-xs font-medium text-[#087f73]">
                {ROLE_NAMES[role.roleCode] ?? role.roleCode}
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
      <section className="rounded-2xl border border-[#dce9e4] bg-white p-4 shadow-sm" aria-label="Filters">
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
          <p className="mt-2 text-xs text-[#8aa39c]">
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
        <p className="py-16 text-center text-sm text-[#65857e]">Loading your dashboard…</p>
      )}

      {data && (
        <div className={`space-y-6 transition-opacity ${loading ? 'opacity-60' : ''}`}>
          {/* Needs attention */}
          <section aria-label="Needs your attention">
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-[#65857e]">Needs your attention</h2>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {cards.map((card) => <AttentionCard key={card.label} {...card} />)}
            </div>
          </section>

          {/* KPI tiles */}
          <section aria-label="Key figures" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
            <KpiTile
              icon={Building2}
              label="Facilities"
              value={kpis.facilities_in_scope}
              note={`${kpis.facilities_with_plans} with a CQI plan`}
            />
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
              icon={Clock3}
              label="Overdue activities"
              value={kpis.overdue_actions}
              note={kpis.overdue_actions ? 'Past due and not completed' : 'None overdue'}
            />
          </section>

          {isMe && <MeResults request={request} stateId={filters.state} lgaId={filters.lga} />}

          {isOversight && <RecOverview request={request} stateId={filters.state} lgaId={filters.lga} />}

          {/* Approval pipeline */}
          <Card title="Approval pipeline" subtitle="Where plans are now. Each reviewer has a set number of days.">
            <Pipeline statusCounts={statusCounts} stages={data.pipeline} />
            {statusCounts.rejected > 0 && (
              <p className="mt-3 text-xs text-[#65857e]">{statusCounts.rejected} rejected {statusCounts.rejected === 1 ? 'plan is' : 'plans are'} not shown above.</p>
            )}
          </Card>

          {/* Charts */}
          <div className="grid gap-6 lg:grid-cols-3">
            <Card
              className="lg:col-span-2"
              title="Average activity progress"
              subtitle="At the end of each month, across all activities. No report yet counts as 0%."
              action={!filters.year && (
                <Select compact label="Range" value={String(range)} onChange={(v) => setRange(Number(v))}>
                  <option value="6">Last 6 months</option>
                  <option value="12">Last 12 months</option>
                </Select>
              )}
            >
              {trend.some((row) => row.accepted_progress != null)
                ? <ProgressTrend data={trend} />
                : <p className="py-16 text-center text-sm text-[#65857e]">No activities in this period yet.</p>}
            </Card>

            <Card title="Plan status">
              {donut.length ? (
                <div className="flex flex-wrap items-center gap-6 sm:flex-nowrap lg:flex-wrap xl:flex-nowrap">
                  <StatusDonut data={donut} />
                  <ul className="w-full space-y-2 text-sm">
                    {donut.map((part) => (
                      <li key={part.key} className="flex items-center justify-between gap-3">
                        <span className="flex items-center gap-2 text-[#24443e]">
                          <span className="h-3 w-3 rounded-sm" style={{ background: part.color }} />
                          {part.label}
                        </span>
                        <span className="font-semibold text-[#123f3a]">{part.plans}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="py-16 text-center text-sm text-[#65857e]">No plans yet.</p>
              )}
            </Card>
          </div>

          {/* Ranking and activity */}
          <div className="grid gap-6 lg:grid-cols-2">
            {ranking && ranking.rows.length > 1
              ? <Ranking key={ranking.level.title} rows={ranking.rows} levelName={ranking.level} onPick={ranking.pick} />
              : (
                <Card title="Your facility" subtitle="Plans and progress at a glance">
                  {data.facilities.length ? data.facilities.map((f) => (
                    <div key={f.facility_id} className="flex items-center justify-between border-t border-[#eef4f2] py-2.5 text-sm first:border-t-0">
                      <span className="font-medium text-[#123f3a]">{f.facility_name}</span>
                      <span className="text-[#4d6660]">{f.plans} {f.plans === 1 ? 'plan' : 'plans'} · {pct(f.accepted_progress)}</span>
                    </div>
                  )) : <p className="py-6 text-center text-sm text-[#65857e]">No plans yet.</p>}
                </Card>
              )}

            <Card title="Recent activity" subtitle="The latest changes you are allowed to see">
              {data.recent_activity.length ? (
                <ul className="divide-y divide-[#eef4f2]">
                  {data.recent_activity.map((row, index) => (
                    <li key={`${row.created_at}-${index}`} className="flex items-start justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="text-sm text-[#123f3a]">{eventText(row)}</p>
                        <p className="text-xs text-[#65857e]">
                          {row.actor_name ?? 'System'}
                          {row.reference && <span className="ml-1.5 whitespace-nowrap font-mono text-[#4d6660]">· {row.reference}</span>}
                        </p>
                      </div>
                      <span className="shrink-0 text-xs text-[#8aa39c]">{timeAgo(row.created_at)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="py-6 text-center text-sm text-[#65857e]">Nothing yet.</p>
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
              <p className="mt-3 text-xs text-[#65857e]">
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
