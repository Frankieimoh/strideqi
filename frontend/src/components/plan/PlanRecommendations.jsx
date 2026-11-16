import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Eye, Flag, Link2, MessageSquare, Plus, Reply } from 'lucide-react';

// Recommendations on a plan's Overview tab (agreed 16 November 2026, from the
// approved mockup). The Focal Person answers them here; supervisors follow
// them and can make a new one about the plan.

const STATUS = {
  open: { label: 'Waiting for a reply', style: 'bg-[#fff1d6] text-[#7a4206]' },
  acknowledged: { label: 'Acknowledged', style: 'bg-[#e8f0fb] text-[#1d4f91]' },
  addressed: { label: 'Addressed', style: 'bg-[#e3f2ed] text-[#064b3e]' },
  withdrawn: { label: 'Withdrawn', style: 'bg-[#edf2f0] text-[#3f5b55]' }
};

const ROLE = {
  super_admin: 'Super Administrator',
  national_admin: 'National Administrator',
  state_admin: 'State Administrator',
  state_coordinator: 'State CQI Coordinator',
  lga_supervisor: 'LGA CQI Supervisor',
  me_officer: 'M&E Officer'
};

const field = 'mt-1 w-full rounded-lg border border-[#b4c9c3] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/15';
const primaryButton = 'inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#087f73] px-3.5 text-sm font-semibold text-white hover:bg-[#066a60] disabled:cursor-not-allowed disabled:bg-[#b9cec9]';
const secondaryButton = 'inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#b4c9c3] bg-white px-3.5 text-sm font-semibold text-[#2e4a44] hover:bg-[#f3f8f6] disabled:opacity-60';

const day = (value) =>
  value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const live = (rec) => rec.status === 'open' || rec.status === 'acknowledged';
const openLink = (rec) => `/recommendations?open=${rec.id}`;

function Badge({ status, label }) {
  const s = STATUS[status] || STATUS.open;
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${s.style}`}>{label || s.label}</span>;
}

function RecommendationItem({ api, rec, onChanged }) {
  const [mode, setMode] = useState(null); // 'respond' | 'address'
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function step(name, comments = '') {
    if ((name === 'respond' || name === 'address') && comments.trim().length < 5) {
      setError('Write a short note (at least 5 characters).');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api(`/recommendations/${rec.id}/${name}`, { method: 'POST', body: { comments: comments.trim() } });
      setMode(null);
      setNote('');
      onChanged({ acknowledge: 'Acknowledged. The author has been told.', respond: 'Reply sent.', address: 'Marked addressed. The author has been told.' }[name]);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const late = live(rec) && rec.due_date && rec.due_date < new Date().toISOString().slice(0, 10);
  return (
    <li className="rounded-xl border border-[#dbe6e2] bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-[#123f3a]">{rec.title}</p>
        <div className="flex items-center gap-2.5">
          {live(rec) && rec.due_date && (
            <span className={`text-xs ${late ? 'font-semibold text-[#a3361f]' : 'text-[#7a4206]'}`}>
              {late ? 'Reply was due' : 'Reply by'} {day(rec.due_date)}
            </span>
          )}
          <Badge status={rec.status} />
        </div>
      </div>
      <p className="mt-1 text-xs text-[#3f5b55]">
        From {rec.is_author ? 'you' : rec.author_name}, {ROLE[rec.author_role] || rec.author_role} · {day(rec.created_at)}
      </p>
      <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-[#24443e]">{rec.body}</p>
      {rec.last_response && (
        <div className="mt-2.5 rounded-lg bg-[#f4f8f7] px-3 py-2.5 text-sm text-[#2e4a44]">
          <p className="text-xs font-semibold text-[#3f5b55]">Latest reply</p>
          <p className="mt-1 whitespace-pre-wrap">{rec.last_response}</p>
        </div>
      )}
      {mode && (
        <div className="mt-3 space-y-2">
          <label htmlFor={`note-${rec.id}`} className="block text-sm font-semibold text-[#2e4a44]">
            {mode === 'respond' ? 'Your reply' : 'What was done'}
          </label>
          <textarea id={`note-${rec.id}`} rows={2} maxLength={3000} value={note} onChange={(e) => setNote(e.target.value)} className={field} />
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {mode ? (
          <>
            <button type="button" disabled={busy} onClick={() => step(mode, note)} className={primaryButton}>
              {busy ? 'Saving…' : mode === 'respond' ? 'Send reply' : 'Mark addressed'}
            </button>
            <button type="button" disabled={busy} onClick={() => { setMode(null); setError(''); }} className={secondaryButton}>Cancel</button>
          </>
        ) : (
          <>
            {rec.can_acknowledge && (
              <button type="button" disabled={busy} onClick={() => step('acknowledge')} className={primaryButton}>
                <Check aria-hidden="true" className="h-4 w-4" /> Acknowledge
              </button>
            )}
            {rec.can_respond && (
              <button type="button" onClick={() => setMode('respond')} className={secondaryButton}>
                <Reply aria-hidden="true" className="h-4 w-4" /> Reply
              </button>
            )}
            {rec.can_address && (
              <button type="button" onClick={() => setMode('address')} className={secondaryButton}>Mark addressed</button>
            )}
            {!rec.responds && (
              <Link to={openLink(rec)} className={secondaryButton}><Eye aria-hidden="true" className="h-4 w-4" /> Open</Link>
            )}
          </>
        )}
      </div>
    </li>
  );
}

function NewPlanRecommendation({ api, plan, onDone, onCancel }) {
  const [form, setForm] = useState({ title: '', body: '', due_date: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key) => (e) => setForm((prev) => ({ ...prev, [key]: e.target.value }));

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/recommendations', {
        method: 'POST',
        body: { target_type: 'plan', plan_id: plan.id, kind: 'general', title: form.title.trim(), body: form.body.trim(), due_date: form.due_date || null }
      });
      onDone('Recommendation sent. The Facility Focal Person has been told.');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} aria-label="New recommendation about this plan" className="mt-3 space-y-3 rounded-xl border-2 border-[#087f73] bg-white p-4">
      <p className="font-semibold text-[#123f3a]">Recommendation about {plan.reference_no}</p>
      <label className="block text-sm font-semibold text-[#2e4a44]">Title
        <input value={form.title} onChange={set('title')} maxLength={200} className={field} placeholder="For example: Add a Saturday sample collection session" />
      </label>
      <label className="block text-sm font-semibold text-[#2e4a44]">What should the facility do, and why?
        <textarea rows={3} value={form.body} onChange={set('body')} maxLength={5000} className={field} />
      </label>
      <label className="block max-w-xs text-sm font-semibold text-[#2e4a44]">Reply by <span className="font-normal text-[#4a6660]">(optional)</span>
        <input type="date" value={form.due_date} onChange={set('due_date')} className={field} />
      </label>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={primaryButton}>{busy ? 'Sending…' : 'Send recommendation'}</button>
        <button type="button" disabled={busy} onClick={onCancel} className={secondaryButton}>Cancel</button>
      </div>
    </form>
  );
}

export default function PlanRecommendations({ api, plan, data, onChanged }) {
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState('');
  if (!data) return null;

  const recs = data.recommendations || [];
  const active = recs.filter(live);
  const closed = recs.filter((r) => !live(r));
  const answering = recs.some((r) => r.responds) || Boolean(data.started_from?.responds);
  const waiting = recs.filter((r) => r.can_acknowledge);
  const nextDue = waiting.map((r) => r.due_date).filter(Boolean).sort()[0];

  // Nothing to show and nothing the viewer can do: no card.
  if (!recs.length && !data.started_from && !data.can_recommend && !data.facility_active) return null;

  const changed = (text) => {
    setMessage(text);
    setCreating(false);
    onChanged();
  };

  return (
    <div className="space-y-3">
      {waiting.length > 0 && (
        <a href="#plan-recommendations" className="flex items-center gap-2.5 rounded-xl border border-[#f1d6a4] bg-[#fff8ec] px-4 py-3 text-sm font-semibold text-[#7a4206] hover:bg-[#fff1d9]">
          <Flag aria-hidden="true" className="h-4 w-4 shrink-0" />
          {waiting.length === 1 ? '1 recommendation is waiting for your reply.' : `${waiting.length} recommendations are waiting for your reply.`}
          {nextDue ? ` Reply by ${day(nextDue)}.` : ''}
          <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
        </a>
      )}

      <section id="plan-recommendations" aria-labelledby="plan-recs-title" className="scroll-mt-4 rounded-xl border border-[#cddcd7] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="plan-recs-title" className="flex items-center gap-2 font-semibold text-[#123f3a]">
            <MessageSquare aria-hidden="true" className="h-[18px] w-[18px]" /> Recommendations for this plan
          </h3>
          {data.can_recommend && !creating ? (
            <button type="button" onClick={() => { setMessage(''); setCreating(true); }} className={primaryButton}>
              <Plus aria-hidden="true" className="h-4 w-4" /> Make a recommendation about this plan
            </button>
          ) : (
            recs.length > 0 && (
              <p className="text-sm text-[#3f5b55]">
                {active.length} still open{closed.length ? ` · ${closed.length} closed` : ''}
              </p>
            )
          )}
        </div>
        <p className="mt-1 text-sm text-[#3f5b55]">
          {answering
            ? 'From the supervisory team. You answer them here or on the Recommendations page.'
            : 'The Facility Focal Person answers these. You can follow them here.'}
        </p>

        {message && <p role="status" className="mt-3 rounded-lg bg-[#e6f4f0] p-3 text-sm text-[#064b3e]">{message}</p>}
        {creating && <NewPlanRecommendation api={api} plan={plan} onDone={changed} onCancel={() => setCreating(false)} />}

        {data.started_from && (
          <div className="mt-3 flex flex-wrap items-center gap-2.5 rounded-xl border border-[#a8d3c8] bg-[#f1f9f6] px-3.5 py-2.5 text-sm text-[#24443e]">
            <Link2 aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span>
              This plan started from <b>{data.started_from.title}</b>, from {data.started_from.author_name},{' '}
              {ROLE[data.started_from.author_role] || data.started_from.author_role}, {day(data.started_from.created_at)}.
            </span>
            <Badge status={data.started_from.status} label={data.started_from.status === 'addressed' ? 'Addressed' : 'Plan started from it'} />
            <Link to={openLink(data.started_from)} className="font-semibold text-[#087f73] underline">Read it</Link>
          </div>
        )}

        {active.length > 0 && (
          <ul className="mt-3 space-y-2.5">
            {active.map((rec) => <RecommendationItem key={rec.id} api={api} rec={rec} onChanged={changed} />)}
          </ul>
        )}
        {!recs.length && !data.started_from && (
          <p className="mt-3 text-sm text-[#3f5b55]">No recommendations about this plan yet.</p>
        )}
        {closed.length > 0 && (
          <details className="mt-3 text-sm text-[#2e4a44]">
            <summary className="cursor-pointer font-semibold">
              Show {closed.length} closed recommendation{closed.length === 1 ? '' : 's'}
            </summary>
            <ul className="mt-2.5 space-y-2.5">
              {closed.map((rec) => <RecommendationItem key={rec.id} api={api} rec={rec} onChanged={changed} />)}
            </ul>
          </details>
        )}
        {data.facility_active > 0 && (
          <p className="mt-3 border-t border-[#e3ebe8] pt-2.5 text-sm text-[#3f5b55]">
            For {plan.facility_name || 'this facility'} as a whole: {data.facility_active} still open.{' '}
            <Link to="/recommendations" className="font-semibold text-[#087f73] underline">See them on the Recommendations page</Link>
          </p>
        )}
      </section>
    </div>
  );
}
