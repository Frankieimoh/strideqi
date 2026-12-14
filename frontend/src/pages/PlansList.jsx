import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';
import { useApi } from '../lib/api.js';
import { STATUS, reviewerName, statusLabel } from '../lib/planStatus.js';
import { reviewStep } from '../lib/planGuide.js';
import MeetingsPanel from '../components/meetings/MeetingsPanel.jsx';

const GUIDE_KEY = 'ecews_bridge_cqi_hide_plan_guide';
const DAY_MS = 24 * 60 * 60 * 1000;

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'mine', label: 'Needs my action' },
  { id: 'draft', label: 'Draft' },
  { id: 'returned', label: 'Returned' },
  { id: 'review', label: 'In review' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Rejected' }
];

const GUIDE_STEPS = [
  { title: 'Start a plan', who: 'Focal Person', text: 'Pick a standard template or a custom plan, and describe the gap you found.' },
  { title: 'Set objectives and activities', who: 'Focal Person', text: 'Write SMART objectives, then the activities, owners and due dates that will reach them.' },
  { title: 'Submit for review', who: 'Focal Person', text: 'A checklist shows anything missing. Editing locks once the plan is submitted.' },
  null, // Review and approval: comes from reviewStep(), built from the state's own chain.
  { title: 'Implement and track', who: 'Focal Person and team', text: 'The team reports progress on their activities, and the Focal Person validates their reports.' }
];

function readHiddenGuide() {
  try {
    return localStorage.getItem(GUIDE_KEY) === '1';
  } catch {
    return false;
  }
}

function saveHiddenGuide(hidden) {
  try {
    if (hidden) localStorage.setItem(GUIDE_KEY, '1');
    else localStorage.removeItem(GUIDE_KEY);
  } catch {
    // Storage can be unavailable (private mode); the guide just shows again.
  }
}

const formatDate = (value) =>
  value
    ? new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
    : '';

function assignmentOf(role) {
  return {
    code: role.roleCode ?? role.code ?? role.role_code,
    scope: role.scopeType ?? role.scope_type,
    stateId: role.stateId ?? role.state_id,
    lgaId: role.lgaId ?? role.lga_id,
    facilityId: role.facilityId ?? role.facility_id
  };
}

/**
 * Works out, for one plan and the signed-in user, what the "Where it is now"
 * column says and whether the row needs this user's action.
 */
function describe(plan, assignments) {
  const isFocal = assignments.some(
    (a) => a.code === 'facility_focal' && a.scope === 'facility' && String(a.facilityId) === String(plan.facility_id)
  );

  const isReviewer = Boolean(plan.review_role) && assignments.some((a) =>
    a.code === plan.review_role && (!plan.review_level || a.scope === plan.review_level) && (
      a.scope === 'national' ||
      (a.scope === 'lga' && String(a.lgaId) === String(plan.lga_id)) ||
      (a.scope === 'state' && String(a.stateId) === String(plan.state_id))
    )
  );

  switch (plan.approval_status) {
    case 'draft':
      return isFocal
        ? { text: 'With you: not yet submitted', mine: true }
        : { text: 'Draft at the facility' };

    case 'revision_required':
      return isFocal
        ? {
          text: `Back with you: returned ${formatDate(plan.last_returned_at)}`,
          detail: plan.last_return_comments,
          mine: true,
          warn: true
        }
        : { text: 'Returned to the facility for revision' };

    case 'submitted':
    case 'under_review': {
      if (!plan.review_role) return { text: 'Submitted for review' };

      const day = Math.max(1, Math.floor((Date.now() - new Date(plan.review_since)) / DAY_MS) + 1);
      const limit = plan.review_due_days ?? 5;
      const late = day > limit;
      const timing = late ? `day ${day}, over the ${limit}-day limit` : `day ${day} of ${limit}`;

      return isReviewer
        ? { text: `Waiting for your review · ${timing}`, mine: true, warn: late }
        : { text: `${plan.review_stage_name || reviewerName({ role_code: plan.review_role, role_name: plan.review_role_name })} · ${timing}`, warn: late };
    }

    case 'approved': {
      const parts = ['Implementation'];
      if (isFocal && plan.pending_validations > 0) {
        parts.push(`${plan.pending_validations} ${plan.pending_validations === 1 ? 'update' : 'updates'} to validate`);
      }
      if (plan.overdue_actions > 0) {
        parts.push(`${plan.overdue_actions} overdue`);
      }
      return {
        text: parts.join(' · '),
        mine: isFocal && plan.pending_validations > 0,
        warn: plan.overdue_actions > 0
      };
    }

    case 'rejected':
      return { text: 'Closed: rejected' };

    default:
      return { text: plan.approval_status };
  }
}

// Board 16: the CQI Plans page has two tabs, the plans and the CQI meetings.
export default function PlansList({ token, roles = [], onSessionExpired }) {
  const api = useApi(token, onSessionExpired);
  const [params] = useSearchParams();
  const view = params.get('view') === 'meetings' ? 'meetings' : 'plans';
  const tab = (id, text, to) => (
    <Link
      to={to}
      aria-current={view === id ? 'page' : undefined}
      className={`-mb-px border-b-2 px-4 py-2 text-sm font-semibold ${view === id ? 'border-[#087f73] text-[#064b3e]' : 'border-transparent text-[#4a6660] hover:text-[#17322d]'}`}
    >
      {text}
    </Link>
  );
  return (
    <div className="space-y-5">
      <nav aria-label="Plans and meetings" className="flex gap-1 border-b border-[#cddcd7]">
        {tab('plans', 'Plans', '/plans')}
        {tab('meetings', 'CQI meetings', '/plans?view=meetings')}
      </nav>
      {view === 'meetings'
        ? <MeetingsPanel api={api} roles={roles} />
        : <PlansView api={api} roles={roles} />}
    </div>
  );
}

function PlansView({ api, roles }) {
  const [plans, setPlans] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [guideHidden, setGuideHidden] = useState(readHiddenGuide);
  const [myChain, setMyChain] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    api('/approval-chains/mine', { signal: controller.signal }).then(setMyChain).catch(() => {});
    return () => controller.abort();
  }, [api]);
  const guideSteps = useMemo(() => GUIDE_STEPS.map((st) => st ?? reviewStep(myChain)), [myChain]);

  useEffect(() => {
    const controller = new AbortController();

    api('/cqi/plans', { signal: controller.signal })
      .then((data) => setPlans(Array.isArray(data) ? data : []))
      .catch((err) => {
        if (err.name !== 'AbortError') setError(err.message);
      });

    return () => controller.abort();
  }, [api]);

  const assignments = useMemo(() => roles.map(assignmentOf), [roles]);
  const isFocalAnywhere = assignments.some((a) => a.code === 'facility_focal');

  const rows = useMemo(
    () => (plans ?? []).map((plan) => ({ plan, where: describe(plan, assignments) })),
    [plans, assignments]
  );

  const counts = useMemo(() => {
    const result = { all: rows.length, mine: 0 };
    for (const { plan, where } of rows) {
      const group = STATUS[plan.approval_status]?.group;
      if (group) result[group] = (result[group] ?? 0) + 1;
      if (where.mine) result.mine += 1;
    }
    return result;
  }, [rows]);

  const term = search.trim().toLowerCase();
  const visible = rows.filter(({ plan, where }) => {
    if (filter === 'mine' && !where.mine) return false;
    if (!['all', 'mine'].includes(filter) && STATUS[plan.approval_status]?.group !== filter) return false;
    if (!term) return true;
    return [plan.reference_no, plan.title, plan.facility_name, plan.lga_name]
      .some((value) => value?.toLowerCase().includes(term));
  });

  function toggleGuide() {
    setGuideHidden((hidden) => {
      saveHiddenGuide(!hidden);
      return !hidden;
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-[#123f3a]">CQI Plans</h2>
          <p className="mt-1 text-sm text-[#4a6660]">
            Plans for the facilities in your scope.
          </p>
        </div>

        {isFocalAnywhere && (
          <Link
            to="/plans/new"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#087f73] px-4 text-sm font-semibold text-white hover:bg-[#066a60]"
          >
            <Plus size={16} aria-hidden="true" />
            New CQI Plan
          </Link>
        )}
      </div>

      {guideHidden ? (
        <button
          type="button"
          onClick={toggleGuide}
          className="min-h-9 rounded-lg border border-dashed border-[#8fb3a9] bg-[#f7fbf9] px-3 text-sm font-semibold text-[#064b3e]"
        >
          Show how a CQI plan works
        </button>
      ) : (
        <section
          aria-labelledby="plan-guide-title"
          className="space-y-4 rounded-2xl border border-[#b9d3cc] bg-white p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 id="plan-guide-title" className="text-base font-bold text-[#123f3a]">
                How a CQI plan works
              </h3>
              <p className="text-sm text-[#4a6660]">
                Five steps from finding a gap to tracking results. Every plan follows the same path.
              </p>
            </div>
            <button
              type="button"
              onClick={toggleGuide}
              className="min-h-10 rounded-lg border border-[#b9d3cc] px-3 text-sm font-semibold text-[#064b3e]"
            >
              Hide guide
            </button>
          </div>

          <ol className="grid gap-3 md:grid-cols-5">
            {guideSteps.map((step, index) => (
              <li
                key={step.title}
                className={`flex flex-col gap-1.5 rounded-xl p-3.5 ${
                  index === 3 ? 'bg-[#e3edfb]' : index === 4 ? 'bg-[#d9efe9]' : 'bg-[#f1f6f4]'
                }`}
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#087f73] text-xs font-bold text-white">
                  {index + 1}
                </span>
                <span className="text-sm font-bold text-[#123f3a]">{step.title}</span>
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[#0b6b5a]">{step.who}</span>
                <span className="text-sm leading-snug text-[#2b4741]">{step.text}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter plans">
        {FILTERS.filter((f) => ['all', 'mine'].includes(f.id) || counts[f.id]).map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={`min-h-9 rounded-full border px-3.5 text-sm font-semibold ${
              filter === f.id
                ? 'border-[#087f73] bg-[#087f73] text-white'
                : 'border-[#b9d3cc] bg-white text-[#123f3a]'
            }`}
          >
            {f.label} · {counts[f.id] ?? 0}
          </button>
        ))}

        <label className="relative ml-auto flex items-center">
          <span className="sr-only">Search plans</span>
          <Search size={16} className="pointer-events-none absolute left-3 text-[#4a6660]" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Reference, title, facility or LGA"
            className="min-h-9 w-72 rounded-lg border border-[#b9d3cc] bg-white pl-9 pr-3 text-sm"
          />
        </label>
      </div>

      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>
      )}

      {plans === null && !error && (
        <p role="status" className="rounded-xl border border-[#cddcd7] bg-white p-6 text-sm text-[#4a6660]">
          Loading CQI plans...
        </p>
      )}

      {plans !== null && (
        <section className="overflow-x-auto rounded-2xl border border-[#cddcd7] bg-white">
          <table className="w-full min-w-[900px] border-collapse text-sm">
            <thead>
              <tr className="bg-[#f1f6f4] text-left text-xs text-[#4d6660]">
                <th className="px-4 py-3 font-semibold">Plan</th>
                <th className="px-4 py-3 font-semibold">Facility</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Where it is now</th>
                <th className="w-40 px-4 py-3 font-semibold">Progress</th>
                <th className="px-4 py-3 font-semibold">Updated</th>
              </tr>
            </thead>
            <tbody>
              {visible.map(({ plan, where }) => {
                const status = STATUS[plan.approval_status];

                return (
                  <tr
                    key={plan.id}
                    className={`border-t border-[#e6efec] align-top ${where.mine ? 'bg-[#fffaf0]' : ''}`}
                  >
                    <td className="px-4 py-3.5">
                      <span className="block text-[11px] font-semibold tracking-wider text-[#4d6660]">
                        {plan.reference_no}
                      </span>
                      <Link
                        to={`/plans/${encodeURIComponent(plan.reference_no)}`}
                        className="font-semibold text-[#0b6b5a] hover:underline"
                      >
                        {plan.title}
                      </Link>
                    </td>
                    <td className="px-4 py-3.5">
                      {plan.facility_name}
                      <span className="block text-xs text-[#4a6660]">{plan.lga_name} · {plan.state_name}</span>
                    </td>
                    <td className="px-4 py-3.5">
                      {['completed', 'closed'].includes(plan.implementation_status) ? (
                        <span className="inline-block whitespace-nowrap rounded-full bg-[#0f3d36] px-2.5 py-0.5 text-xs font-semibold text-white">Completed</span>
                      ) : (
                        <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${status?.className ?? ''}`}>
                          {statusLabel(plan.approval_status, { short: true })}
                        </span>
                      )}
                    </td>
                    <td className={`px-4 py-3.5 ${where.warn ? 'font-semibold text-[#8a4b08]' : ''}`}>
                      {where.text}
                      {where.detail && (
                        <span className="mt-1 block max-w-sm text-xs font-normal text-[#5a4a2c]">
                          “{where.detail}”
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      {plan.approval_status !== 'approved' ? (
                        <span className="text-[#4a6660]">Starts after approval</span>
                      ) : plan.actions_count > 0 ? (
                        <div className="flex items-center gap-2">
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#e1ece8]">
                            <div
                              className="h-full bg-[#087f73]"
                              style={{ width: `${Math.min(100, plan.accepted_progress ?? 0)}%` }}
                            />
                          </div>
                          <b>{plan.accepted_progress ?? 0}%</b>
                        </div>
                      ) : (
                        <span className="text-[#4a6660]">No activities yet</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-[#4a6660]">{formatDate(plan.updated_at)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {visible.length === 0 && (
            <p className="p-6 text-sm text-[#4a6660]">
              {rows.length === 0 ? 'No CQI plans in your scope yet.' : 'No plans match this filter.'}
            </p>
          )}
        </section>
      )}

      {rows.length > 0 && (
        <p className="text-sm text-[#4a6660]">
          Rows that need your action are highlighted. "Where it is now" shows who holds each plan and what happens next.
        </p>
      )}
    </div>
  );
}
