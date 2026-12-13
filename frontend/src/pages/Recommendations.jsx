import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Lightbulb, Plus } from 'lucide-react';
import { useApi } from '../lib/api.js';
import { ROLE_LABELS as ROLE } from '../lib/roles.js';
import AreaBox from '../components/layout/AreaBox.jsx';

// Recommendations (requirements section 12). Supervisors, coordinators, M&E
// officers and admins advise a state, LGA, facility or plan. The person
// responsible there acknowledges, replies and marks it addressed. A
// recommendation to a facility can ask it to start a CQI project.

const field = 'mt-1 w-full rounded-lg border border-[#b4c9c3] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/15';
const labelCss = 'block text-sm font-semibold text-[#2e4a44]';
const primaryButton = 'rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066a60] disabled:cursor-not-allowed disabled:bg-[#b9cec9]';
const secondaryButton = 'rounded-lg border border-[#b4c9c3] bg-white px-4 py-2 text-sm font-semibold text-[#2e4a44] hover:bg-[#f3f8f6] disabled:opacity-60';

const STATUS = {
  open: { label: 'Waiting for a reply', style: 'bg-[#fff1d6] text-[#8a4b08]' },
  acknowledged: { label: 'Acknowledged', style: 'bg-[#e8f0fb] text-[#1d4f91]' },
  addressed: { label: 'Addressed', style: 'bg-[#e6f4f0] text-[#064b3e]' },
  withdrawn: { label: 'Withdrawn', style: 'bg-[#edf2f0] text-[#4a6660]' }
};

const RESPONDER = {
  state: 'the State CQI Coordinator',
  get lga() { return `the ${ROLE.lga_supervisor} of the LGA`; },
  facility: 'the Facility Focal Person',
  plan: 'the Facility Focal Person'
};

const EVENT = {
  created: 'Made the recommendation',
  acknowledged: 'Acknowledged it',
  responded: 'Replied',
  addressed: 'Marked it addressed',
  reopened: 'Reopened it',
  withdrawn: 'Withdrew it',
  plan_started: 'Started a CQI plan from it'
};

const VIEWS = [
  ['for_me', 'For you'],
  ['mine', 'Made by you'],
  ['all', 'All I can see']
];

const STATUS_FILTERS = [
  ['active', 'Still open'],
  ['addressed', 'Addressed'],
  ['withdrawn', 'Withdrawn'],
  ['', 'All']
];

const day = (value) =>
  value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null;
const when = (value) =>
  value ? new Date(value).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const today = () => new Date().toISOString().slice(0, 10);

function StatusBadge({ status }) {
  const s = STATUS[status] || { label: status, style: '' };
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${s.style}`}>{s.label}</span>;
}

function overdue(rec) {
  return rec.due_date && ['open', 'acknowledged'].includes(rec.status) && rec.due_date < today();
}

// ------------------------------------------------------------- new form

function NewRecommendation({ api, onCreated, onCancel }) {
  const [targets, setTargets] = useState(null);
  const [plans, setPlans] = useState({ facilityId: null, rows: [] });
  const [form, setForm] = useState({
    target_type: 'facility', state_id: '', lga_id: '', facility_id: '', plan_id: '',
    kind: 'general', title: '', body: '', due_date: ''
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api('/recommendations/targets')
      .then((data) => {
        if (!active) return;
        setTargets(data);
        // An LGA Supervisor with one LGA, or a state user with one state, starts there.
        setForm((f) => ({
          ...f,
          state_id: data.states.length === 1 ? data.states[0].id : f.state_id,
          lga_id: data.lgas.length === 1 ? data.lgas[0].id : f.lga_id
        }));
      })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [api]);

  const needsPlans = form.target_type === 'plan' && form.facility_id;
  useEffect(() => {
    if (!needsPlans) return undefined;
    let active = true;
    api(`/recommendations/targets/plans?facility_id=${form.facility_id}`)
      .then((rows) => { if (active) setPlans({ facilityId: form.facility_id, rows }); })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [api, needsPlans, form.facility_id]);

  const set = (key) => (event) => {
    const value = event.target.value;
    setForm((f) => {
      const next = { ...f, [key]: value };
      if (key === 'state_id') { next.lga_id = ''; next.facility_id = ''; next.plan_id = ''; }
      if (key === 'lga_id') { next.facility_id = ''; next.plan_id = ''; }
      if (key === 'facility_id') next.plan_id = '';
      if (key === 'target_type' && value !== 'facility') next.kind = 'general';
      return next;
    });
  };

  if (!targets && !error) return <p role="status" className="text-sm text-[#4a6660]">Loading the places you cover…</p>;

  const stateLgas = (targets?.lgas || []).filter((l) => !form.state_id || String(l.state_id) === String(form.state_id));
  const lgaFacilities = (targets?.facilities || []).filter((f) => String(f.lga_id) === String(form.lga_id));
  const planRows = plans.facilityId === form.facility_id ? plans.rows : [];
  const types = [
    ...(targets?.states.length ? [['state', 'A state']] : []),
    ['lga', 'An LGA'],
    ['facility', 'A facility'],
    ['plan', 'A CQI plan']
  ];
  const showState = (targets?.states.length || 0) > 1 || form.target_type === 'state';
  const showLga = form.target_type !== 'state';
  const showFacility = form.target_type === 'facility' || form.target_type === 'plan';

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const body = {
      target_type: form.target_type,
      kind: form.kind,
      title: form.title,
      body: form.body,
      due_date: form.due_date || null
    };
    if (form.target_type === 'state') body.state_id = form.state_id || undefined;
    if (form.target_type === 'lga') body.lga_id = form.lga_id || undefined;
    if (form.target_type === 'facility') body.facility_id = form.facility_id || undefined;
    if (form.target_type === 'plan') body.plan_id = form.plan_id || undefined;
    try {
      const result = await api('/recommendations', { method: 'POST', body });
      onCreated(result);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4 rounded-xl border border-[#b4c9c3] bg-white p-5">
      <div>
        <h3 className="text-lg font-semibold text-[#17322d]">New recommendation</h3>
        <p className="text-sm text-[#4a6660]">
          Say what you saw and what you advise. The person responsible there is told in-app and replies here.
        </p>
      </div>

      <fieldset>
        <legend className={labelCss}>Who is it for?</legend>
        <div className="mt-1.5 flex flex-wrap gap-2">
          {types.map(([value, text]) => (
            <label key={value} className={`cursor-pointer rounded-lg border px-3.5 py-2 text-sm font-semibold ${form.target_type === value ? 'border-[#087f73] bg-[#e6f4f0] text-[#064b3e]' : 'border-[#b4c9c3] bg-white text-[#17322d]'}`}>
              <input type="radio" name="target_type" value={value} checked={form.target_type === value} onChange={set('target_type')} className="sr-only" />
              {text}
            </label>
          ))}
        </div>
        <p className="mt-1 text-xs text-[#4a6660]">It goes to {RESPONDER[form.target_type]}.</p>
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {showState && (
          <div>
            <label htmlFor="rec-state" className={labelCss}>State</label>
            <select id="rec-state" value={form.state_id} onChange={set('state_id')} className={field}>
              <option value="">Choose a state</option>
              {targets?.states.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        )}
        {showLga && (
          <div>
            <label htmlFor="rec-lga" className={labelCss}>LGA</label>
            <select id="rec-lga" value={form.lga_id} onChange={set('lga_id')} className={field}>
              <option value="">Choose an LGA</option>
              {stateLgas.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </div>
        )}
        {showFacility && (
          <div>
            <label htmlFor="rec-facility" className={labelCss}>Facility</label>
            <select id="rec-facility" value={form.facility_id} onChange={set('facility_id')} disabled={!form.lga_id} className={field}>
              <option value="">{form.lga_id ? 'Choose a facility' : 'Choose the LGA first'}</option>
              {lgaFacilities.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </div>
        )}
        {form.target_type === 'plan' && (
          <div>
            <label htmlFor="rec-plan" className={labelCss}>CQI plan</label>
            <select id="rec-plan" value={form.plan_id} onChange={set('plan_id')} disabled={!form.facility_id} className={field}>
              <option value="">{form.facility_id ? (planRows.length ? 'Choose a plan' : 'No plans at this facility') : 'Choose the facility first'}</option>
              {planRows.map((p) => <option key={p.id} value={p.id}>{p.reference_no}: {p.title}</option>)}
            </select>
          </div>
        )}
      </div>

      {form.target_type === 'facility' && (
        <fieldset>
          <legend className={labelCss}>What are you asking for?</legend>
          <div className="mt-1.5 grid gap-2 md:grid-cols-2">
            {[
              ['general', 'General advice', 'Something the facility should look at or do.'],
              ['start_project', 'Start a CQI project', 'You saw a gap that needs a CQI plan. The Focal Person can start one straight from this.']
            ].map(([value, title, text]) => (
              <label key={value} className={`cursor-pointer rounded-xl border-2 p-3 ${form.kind === value ? 'border-[#087f73] bg-[#e6f4f0]' : 'border-[#cddcd7] bg-white'}`}>
                <input type="radio" name="kind" value={value} checked={form.kind === value} onChange={set('kind')} className="sr-only" />
                <span className="block font-semibold text-[#17322d]">{title}</span>
                <span className="mt-0.5 block text-sm text-[#4d6660]">{text}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <div>
        <label htmlFor="rec-title" className={labelCss}>Title</label>
        <input id="rec-title" value={form.title} onChange={set('title')} maxLength={200} className={field}
          placeholder={form.kind === 'start_project' ? 'For example: Improve viral load sample collection' : 'For example: Update the VL due list every week'} />
      </div>
      <div>
        <label htmlFor="rec-body" className={labelCss}>What did you see, and what do you advise?</label>
        <textarea id="rec-body" rows={4} value={form.body} onChange={set('body')} maxLength={5000} className={field}
          placeholder="Describe the gap in numbers where you can. Do not include client names or other client details." />
      </div>
      <div className="max-w-xs">
        <label htmlFor="rec-due" className={labelCss}>Reply by <span className="font-normal text-[#4a6660]">(optional)</span></label>
        <input id="rec-due" type="date" min={today()} value={form.due_date} onChange={set('due_date')} className={field} />
      </div>

      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onCancel} disabled={busy} className={secondaryButton}>Cancel</button>
        <button type="submit" disabled={busy} className={primaryButton}>{busy ? 'Sending…' : 'Send recommendation'}</button>
      </div>
    </form>
  );
}

// ------------------------------------------------------------- detail

function Detail({ api, id, onClose, onChanged }) {
  const [rec, setRec] = useState(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    api(`/recommendations/${id}`)
      .then((data) => { if (active) { setRec(data); setError(''); } })
      .catch((err) => {
        if (active) setError(err.status === 404 ? 'This recommendation was not found, or you cannot see it.' : err.message);
      });
    return () => { active = false; };
  }, [api, id, reload]);

  async function step(name, needsNote) {
    if (needsNote && note.trim().length < 5) {
      setError('Write a short note first (at least 5 characters).');
      return;
    }
    setBusy(name);
    setError('');
    setMessage('');
    try {
      await api(`/recommendations/${id}/${name}`, { method: 'POST', body: { comments: note.trim() } });
      setNote('');
      setMessage({
        acknowledge: 'Acknowledged. The author has been told.',
        respond: 'Reply sent.',
        address: 'Marked as addressed. The author has been told.',
        reopen: 'Reopened. The people responsible have been told.',
        withdraw: 'Withdrawn.'
      }[name]);
      setReload((k) => k + 1);
      onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  if (!rec) {
    return (
      <div className="rounded-xl border border-[#cddcd7] bg-white p-5">
        {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : <p role="status" className="text-sm text-[#4a6660]">Loading…</p>}
        <button type="button" onClick={onClose} className={`${secondaryButton} mt-3`}>Back to the list</button>
      </div>
    );
  }

  const live = ['open', 'acknowledged'].includes(rec.status);
  const canWrite = rec.can_respond || rec.can_address || rec.can_reopen || rec.can_withdraw || rec.can_acknowledge;

  return (
    <article aria-label={rec.title} className="space-y-4 rounded-xl border-2 border-[#087f73] bg-white p-5">
      <button type="button" onClick={onClose} className="inline-flex items-center gap-1 text-sm font-semibold text-[#087f73] hover:underline">
        <ArrowLeft aria-hidden="true" className="h-4 w-4" /> Back to the list
      </button>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-[#4a6660]">{rec.kind === 'start_project' ? 'Asks for a CQI project · ' : ''}For {rec.target_label}</p>
          <h3 className="mt-0.5 text-xl font-bold text-[#17322d]">{rec.title}</h3>
          {rec.answered_up && (
            <p className="mt-2 rounded-lg bg-[#f2f7fd] px-3 py-2 text-sm text-[#1d4f91]">
              Answered by the {ROLE.state_coordinator}, because {rec.lga_name} has no {ROLE.lga_supervisor} yet.
            </p>
          )}
          <p className="mt-1 text-sm text-[#4d6660]">
            From {rec.author_name}, {ROLE[rec.author_role] || rec.author_role} · {day(rec.created_at)}
            {rec.due_date && <> · Reply by <span className={overdue(rec) ? 'font-semibold text-[#8f2b1c]' : ''}>{day(rec.due_date)}{overdue(rec) ? ' (overdue)' : ''}</span></>}
          </p>
        </div>
        <StatusBadge status={rec.status} />
      </div>
      <p className="whitespace-pre-wrap rounded-lg bg-[#f8fbfa] p-3 text-sm leading-relaxed text-[#17322d]">{rec.body}</p>

      {rec.target_type === 'plan' && rec.plan_reference && (
        <p className="text-sm">
          About plan <Link to={`/plans/${encodeURIComponent(rec.plan_reference)}/overview`} className="font-semibold text-[#087f73] underline">{rec.plan_reference}</Link>: {rec.plan_title}
        </p>
      )}
      {rec.started_plans?.length > 0 && (
        <div className="text-sm">
          <p className="font-semibold text-[#2e4a44]">Plans started from this</p>
          <ul className="mt-1 space-y-0.5">
            {rec.started_plans.map((p) => (
              <li key={p.id}>
                <Link to={`/plans/${encodeURIComponent(p.reference_no)}/overview`} className="font-semibold text-[#087f73] underline">{p.reference_no}</Link> {p.title}
              </li>
            ))}
          </ul>
        </div>
      )}

      <section aria-label="History">
        <h4 className="text-sm font-semibold text-[#2e4a44]">History</h4>
        <ol className="mt-2 space-y-2 border-l-2 border-[#cddcd7] pl-4">
          {rec.events.map((e, i) => (
            <li key={i} className="text-sm">
              <p className="text-[#17322d]">
                <strong>{e.actor_name}</strong> · {EVENT[e.action] || e.action}
                {e.plan_reference && <> (<Link to={`/plans/${encodeURIComponent(e.plan_reference)}/overview`} className="text-[#087f73] underline">{e.plan_reference}</Link>)</>}
                <span className="text-[#4a6660]"> · {when(e.created_at)}</span>
              </p>
              {e.comments && <p className="mt-0.5 whitespace-pre-wrap text-[#4d6660]">{e.comments}</p>}
            </li>
          ))}
        </ol>
      </section>

      {message && <p role="status" className="rounded-lg bg-[#e6f4f0] p-3 text-sm text-[#064b3e]">{message}</p>}

      {rec.can_start_plan && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#9fd0c5] bg-[#e6f4f0] p-4 text-sm text-[#064b3e]">
          <p>This recommendation asks your facility to start a CQI project. The new plan is linked to it, and the author is told.</p>
          <Link to={`/plans/new?recommendation=${rec.id}`} className={primaryButton}>Start a plan from this</Link>
        </div>
      )}

      {canWrite && (
        <div className="space-y-2 rounded-xl border border-[#b4c9c3] p-4">
          <label htmlFor="rec-note" className={labelCss}>
            {rec.responds ? 'Your reply' : 'Note'}
            <span className="font-normal text-[#4a6660]"> (needed to reply, mark addressed or reopen)</span>
          </label>
          <textarea id="rec-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={3000} className={field}
            placeholder={rec.responds ? 'What have you done, or what will you do?' : ''} />
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <div className="flex flex-wrap gap-2">
            {rec.can_acknowledge && (
              <button type="button" disabled={Boolean(busy)} onClick={() => step('acknowledge', false)} className={secondaryButton}>
                {busy === 'acknowledge' ? 'Saving…' : 'Acknowledge'}
              </button>
            )}
            {rec.can_respond && (
              <button type="button" disabled={Boolean(busy)} onClick={() => step('respond', true)} className={secondaryButton}>
                {busy === 'respond' ? 'Sending…' : 'Send reply'}
              </button>
            )}
            {rec.can_address && (
              <button type="button" disabled={Boolean(busy)} onClick={() => step('address', true)} className={primaryButton}>
                {busy === 'address' ? 'Saving…' : 'Mark addressed'}
              </button>
            )}
            {rec.can_reopen && (
              <button type="button" disabled={Boolean(busy)} onClick={() => step('reopen', true)} className={primaryButton}>
                {busy === 'reopen' ? 'Saving…' : 'Reopen'}
              </button>
            )}
            {rec.can_withdraw && (
              <button type="button" disabled={Boolean(busy)} onClick={() => step('withdraw', false)} className={`${secondaryButton} text-[#8f2b1c]`}>
                {busy === 'withdraw' ? 'Saving…' : 'Withdraw'}
              </button>
            )}
          </div>
          {rec.is_author && live && <p className="text-xs text-[#4a6660]">Withdraw it if it no longer applies. The history stays.</p>}
        </div>
      )}
      {!canWrite && error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </article>
  );
}

// ------------------------------------------------------------- page

function Row({ rec, onOpen }) {
  return (
    <li>
      <button type="button" onClick={onOpen}
        className="w-full rounded-xl border border-[#cddcd7] bg-white p-4 text-left hover:border-[#9fd0c5] focus:outline-none focus:ring-2 focus:ring-[#087f73]/30">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-[#4a6660]">
              {rec.kind === 'start_project' && <span className="mr-1.5 rounded bg-[#e6f4f0] px-1.5 py-0.5 font-semibold text-[#064b3e]">CQI project</span>}
              For {rec.target_label}
            </p>
            <p className="mt-1 font-semibold text-[#17322d]">{rec.title}</p>
            {rec.answered_up && (
              <p className="mt-2 rounded-lg bg-[#f2f7fd] px-3 py-2 text-sm text-[#1d4f91]">
                Answered by the {ROLE.state_coordinator}, because {rec.lga_name} has no {ROLE.lga_supervisor} yet.
              </p>
            )}
            <p className="mt-0.5 line-clamp-2 text-sm text-[#4d6660]">{rec.last_response ? `Latest reply: ${rec.last_response}` : rec.body}</p>
          </div>
          <StatusBadge status={rec.status} />
        </div>
        <p className="mt-2 text-xs text-[#4a6660]">
          From {rec.author_name} · {day(rec.created_at)}
          {rec.due_date && <> · Reply by <span className={overdue(rec) ? 'font-semibold text-[#8f2b1c]' : ''}>{day(rec.due_date)}{overdue(rec) ? ' (overdue)' : ''}</span></>}
          {rec.started_plans?.length ? ` · ${rec.started_plans.length === 1 ? '1 plan' : `${rec.started_plans.length} plans`} started` : ''}
        </p>
      </button>
    </li>
  );
}

export default function Recommendations({ token, onSessionExpired, showArea = false }) {
  const api = useApi(token, onSessionExpired);
  const [params, setParams] = useSearchParams();
  const openId = params.get('open');
  const view = params.get('view') || '';
  const status = params.has('status') ? params.get('status') : 'active';
  // One Area box (board 14): a place and everything under it.
  const area = params.get('area') ? { id: params.get('area'), name: params.get('place') || 'Chosen place', level: params.get('level') || '' } : null;

  const [summary, setSummary] = useState(null);
  const [list, setList] = useState({ key: null, rows: [] });
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    api('/recommendations/summary')
      .then((data) => { if (active) setSummary(data); })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [api, reload]);

  // Until a tab is picked: authors who answer nothing start on what they made.
  const effectiveView = view || (summary && summary.can_recommend && !summary.active_for_me ? 'mine' : 'for_me');
  const areaId = area?.id || '';
  const listKey = `${effectiveView}|${status}|${areaId}|${reload}`;

  useEffect(() => {
    if (!summary) return undefined;
    let active = true;
    const query = new URLSearchParams({ view: effectiveView, ...(status ? { status } : {}), ...(areaId ? { area: areaId } : {}) });
    api(`/recommendations?${query}`)
      .then((rows) => { if (active) { setList({ key: listKey, rows }); setError(''); } })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [api, summary, effectiveView, status, listKey, areaId]);

  const update = (changes) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    setParams(next);
  };

  const counts = summary ? { for_me: summary.active_for_me, mine: summary.mine_active } : {};
  const loading = list.key !== listKey;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-[#123f3a]">Recommendations</h2>
          <p className="mt-1 max-w-3xl text-sm text-[#4a6660]">
            Advice from supervisory visits and data reviews. The person responsible acknowledges it, replies, and marks it addressed.
            A facility asked to start a CQI project can start the plan from here.
          </p>
        </div>
        {summary?.can_recommend && !creating && (
          <button type="button" onClick={() => { setMessage(''); setCreating(true); update({ open: null }); }} className={`${primaryButton} inline-flex items-center gap-1.5`}>
            <Plus aria-hidden="true" className="h-4 w-4" /> New recommendation
          </button>
        )}
      </div>

      {message && <p role="status" className="rounded-lg bg-[#e6f4f0] p-3 text-sm text-[#064b3e]">{message}</p>}

      {creating && (
        <NewRecommendation
          api={api}
          onCancel={() => setCreating(false)}
          onCreated={(result) => {
            setCreating(false);
            setMessage(result.message);
            setReload((k) => k + 1);
            update({ view: 'mine', status: null, open: result.recommendation.id });
          }}
        />
      )}

      {openId && !creating && (
        <Detail
          key={openId}
          api={api}
          id={openId}
          onClose={() => update({ open: null })}
          onChanged={() => setReload((k) => k + 1)}
        />
      )}

      {!openId && !creating && (
        <>
          {showArea && (
            <div className="flex flex-wrap items-end gap-3">
              <AreaBox api={api} value={area} id="recommendations-area"
                onChange={(unit) => update({ area: unit?.id ?? null, place: unit?.name ?? null, level: unit?.level || null })} />
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div role="tablist" aria-label="Which recommendations" className="flex flex-wrap gap-1 rounded-xl bg-[#e9f1ef] p-1">
              {VIEWS.map(([id, text]) => (
                <button key={id} role="tab" type="button" aria-selected={effectiveView === id} onClick={() => update({ view: id })}
                  className={`rounded-lg px-3.5 py-1.5 text-sm font-semibold ${effectiveView === id ? 'bg-white text-[#064b3e] shadow-sm' : 'text-[#4d6660] hover:text-[#17322d]'}`}>
                  {text}{counts[id] ? ` (${counts[id]})` : ''}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-sm text-[#4d6660]">
              Show
              <select value={status} onChange={(e) => update({ status: e.target.value })} className="rounded-lg border border-[#b4c9c3] bg-white px-2.5 py-1.5 text-sm text-[#17322d]">
                {STATUS_FILTERS.map(([value, text]) => <option key={value || 'all'} value={value}>{text}</option>)}
              </select>
            </label>
          </div>

          {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          {loading && !error && <p role="status" className="text-sm text-[#4a6660]">Loading recommendations…</p>}
          {!loading && !list.rows.length && (
            <div className="rounded-xl border border-dashed border-[#b4c9c3] bg-white p-8 text-center text-sm text-[#4a6660]">
              <Lightbulb aria-hidden="true" className="mx-auto mb-2 h-6 w-6 text-[#9fbfb8]" />
              {effectiveView === 'for_me'
                ? 'Nothing waiting for you here.'
                : effectiveView === 'mine'
                  ? (summary?.can_recommend ? 'You have not made any recommendations here yet.' : 'Your role does not make recommendations.')
                  : 'No recommendations here yet.'}
            </div>
          )}
          {!loading && list.rows.length > 0 && (
            <ul className="space-y-3">
              {list.rows.map((rec) => <Row key={rec.id} rec={rec} onOpen={() => update({ open: rec.id })} />)}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
