import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Circle, Lightbulb, Plus, Pencil, Sparkles, Trash2 } from 'lucide-react';
import { SMART_CRITERIA, smartCheck, formatValue, formatLongDate } from '../../lib/smart.js';
import { coachObjective } from '../../lib/smartCoach.js';
import PopUp, { CloseButton } from '../layout/PopUp.jsx';

const UNITS = [
  ['Percent', 'Percent (%)'],
  ['Number', 'Number'],
  ['Minutes', 'Minutes'],
  ['Hours', 'Hours'],
  ['Days', 'Days'],
  ['Weeks', 'Weeks'],
  ['Months', 'Months']
];

const field = 'mt-1 w-full rounded-lg border border-[#b4c9c3] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/15';
const label = 'block text-sm font-semibold text-[#2e4a44]';
const primaryButton = 'rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066a60] disabled:cursor-not-allowed disabled:bg-[#b9cec9]';
const secondaryButton = 'rounded-lg border border-[#b4c9c3] bg-white px-4 py-2 text-sm font-semibold text-[#2e4a44] hover:bg-[#f3f8f6] disabled:opacity-60';

const isPercent = (unit) => /percent|%/i.test(String(unit || ''));
const num = (value) => (value === '' || value == null ? null : Number(value));
const text = (value) => (value == null ? '' : String(Number(value)));
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** The percentage worked out from a count, rounded as the server rounds it. */
function percentFrom(count, total) {
  const n = num(count);
  const d = num(total);
  if (n == null || d == null || !(d > 0) || n < 0 || n > d) return null;
  return Math.round((n / d) * 10000) / 100;
}

const toForm = (item) => ({
  statement: item?.statement || '',
  bl_start: item?.baseline_record?.period_start || '',
  bl_end: item?.baseline_record?.period_end || '',
  bl_count: text(item?.baseline_record?.numerator),
  bl_total: text(item?.baseline_record?.denominator),
  bl_source: item?.baseline_record?.source_note || item?.data_source || '',
  bl_note: item?.baseline_record?.note || '',
  baseline: item?.baseline == null ? '' : String(Number(item.baseline)),
  target: item?.target == null ? '' : String(Number(item.target)),
  unit: item?.unit === '%' ? 'Percent' : item?.unit || 'Percent',
  target_date: item?.target_date ? String(item.target_date).slice(0, 10) : '',
  feasibility_evidence: item?.feasibility_evidence || '',
  relevance_rationale: item?.relevance_rationale || '',
  numerator_definition: item?.numerator_definition || '',
  denominator_definition: item?.denominator_definition || '',
  data_source: item?.data_source || ''
});

/** The baseline the objective will carry: worked out from the count for a percentage. */
const baselineOf = (form) => (isPercent(form.unit) ? percentFrom(form.bl_count, form.bl_total) : num(form.baseline));

const hasBaselineEntry = (form) =>
  [form.bl_start, form.bl_end, form.bl_count, form.bl_total, form.bl_source].some((v) => String(v).trim() !== '')
  || (!isPercent(form.unit) && form.baseline !== '');

// Only the objective fields: this is also what the AI check receives.
const toPayload = (form) => ({
  statement: form.statement.trim(),
  baseline: baselineOf(form),
  target: form.target === '' ? null : Number(form.target),
  unit: form.unit.trim() || null,
  target_date: form.target_date || null,
  feasibility_evidence: form.feasibility_evidence.trim() || null,
  relevance_rationale: form.relevance_rationale.trim() || null
});

function SmartBadges({ checks }) {
  return (
    <ul aria-label="SMART check" className="flex gap-1">
      {SMART_CRITERIA.map((c) => (
        <li
          key={c.key}
          title={`${c.label}: ${checks?.[c.key] ? 'passes' : 'needs work'}`}
          className={`flex h-6 w-6 items-center justify-center rounded-md text-xs font-bold ${
            checks?.[c.key] ? 'bg-[#d9efe9] text-[#064b3e]' : 'bg-[#fff1d9] text-[#8a4b08]'
          }`}
        >
          <span aria-hidden="true">{c.letter}</span>
          <span className="sr-only">{c.label} {checks?.[c.key] ? 'passes' : 'needs work'}</span>
        </li>
      ))}
    </ul>
  );
}

function CoachNote({ note }) {
  const Icon = note.level === 'problem' ? AlertTriangle : Lightbulb;
  return (
    <li className={`flex gap-1.5 text-xs leading-5 ${note.level === 'problem' ? 'text-[#8a4b08]' : 'text-[#4d6660]'}`}>
      <Icon aria-label={note.level === 'problem' ? 'To fix' : 'Suggestion'} className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>{note.text}</span>
    </li>
  );
}

// Rules (ticks) decide whether the plan can be submitted; the coach's notes are advice.
function CoachPanel({ form, planTitle, onUse }) {
  const { checks, score } = smartCheck(form);
  const coach = coachObjective(form, { planTitle });
  return (
    <section aria-labelledby="coach-title" className="rounded-xl border border-[#cddcd7] bg-[#f7faf9] p-4">
      <h4 id="coach-title" className="text-sm font-semibold text-[#17322d]">SMART check and coach</h4>
      <p className="text-xs text-[#4a6660]">{score} of 5 rules pass. {coach.summary}</p>
      <ul className="mt-3 space-y-3">
        {SMART_CRITERIA.map((c) => (
          <li key={c.key} className="text-sm">
            <div className="flex gap-2">
              {checks[c.key]
                ? <CheckCircle2 aria-label="Rule passes" className="mt-0.5 h-4 w-4 shrink-0 text-[#087f73]" />
                : <Circle aria-label="Rule not met" className="mt-0.5 h-4 w-4 shrink-0 text-[#b7791f]" />}
              <p className={checks[c.key] ? 'text-[#2e4a44]' : 'font-semibold text-[#17322d]'}>{c.label}</p>
            </div>
            {coach.criteria[c.key].notes.length > 0 && (
              <ul className="ml-6 mt-1 space-y-1">
                {coach.criteria[c.key].notes.map((note) => <CoachNote key={note.text} note={note} />)}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {coach.suggested_statement && (
        <div className="mt-4 rounded-lg border border-[#cddcd7] bg-white p-3 text-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#4a6660]">Suggested wording</p>
          <p className="mt-1 text-[#17322d]">{coach.suggested_statement}</p>
          <button type="button" onClick={() => onUse(coach.suggested_statement)} className="mt-2 font-semibold text-[#087f73] hover:underline">
            Use this wording
          </button>
        </div>
      )}
      <p className="mt-3 text-[11px] leading-4 text-[#5f7a74]">
        The coach runs on this computer and needs no internet. Ticks are the rules needed to submit; notes are advice.
      </p>
    </section>
  );
}

function AiPanel({ enabled, result, busy, error, onAsk, onUse, disabled }) {
  if (!enabled) {
    return (
      <p className="rounded-xl border border-dashed border-[#b4c9c3] p-4 text-xs leading-5 text-[#4a6660]">
        AI suggestions are not switched on for this system. The coach above works without them.
      </p>
    );
  }
  return (
    <section aria-labelledby="ai-title" className="rounded-xl border border-[#c8daf3] bg-[#f5f9fe] p-4">
      <div className="flex items-center justify-between gap-2">
        <h4 id="ai-title" className="flex items-center gap-1.5 text-sm font-semibold text-[#1d4f91]">
          <Sparkles aria-hidden="true" className="h-4 w-4" /> AI suggestions
        </h4>
        <button type="button" onClick={onAsk} disabled={busy || disabled} className="rounded-lg border border-[#a9c4ea] bg-white px-3 py-1.5 text-xs font-semibold text-[#1d4f91] hover:bg-[#eaf2fc] disabled:opacity-60">
          {busy ? 'Checking…' : result ? 'Check again' : 'Get suggestions'}
        </button>
      </div>
      <p className="mt-1 text-xs text-[#4d6a91]">
        Reads only this objective and the plan title. Advice only: you decide what to keep.
      </p>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      {result && (
        <div className="mt-3 space-y-3 text-sm">
          <p className="text-[#17322d]">{result.summary}</p>
          <ul className="space-y-1.5">
            {SMART_CRITERIA.map((c) => {
              const item = result.criteria[c.key];
              return (
                <li key={c.key} className="flex gap-2">
                  <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded text-[11px] font-bold ${item.ok ? 'bg-[#d9efe9] text-[#064b3e]' : 'bg-[#fff1d9] text-[#8a4b08]'}`}>
                    {c.letter}
                  </span>
                  <span className="text-[#2e4a44]">{item.comment}</span>
                </li>
              );
            })}
          </ul>
          {result.suggested_statement && (
            <div className="rounded-lg border border-[#c8daf3] bg-white p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#4d6a91]">Suggested wording</p>
              <p className="mt-1 text-[#17322d]">{result.suggested_statement}</p>
              <button type="button" onClick={() => onUse(result.suggested_statement)} className="mt-2 text-sm font-semibold text-[#087f73] hover:underline">
                Use this wording
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

const BASELINE_STATUS = {
  submitted: { text: 'Waiting for an M&E Officer to verify it.', className: 'bg-[#f2f7fd] text-[#1d4f91]' },
  verified: { text: 'Verified by M&E. It can no longer be changed.', className: 'bg-[#e6f4f0] text-[#064b3e]' },
  returned: { text: 'Returned by M&E. Correct it below and save; it goes back to them.', className: 'bg-[#fff4e5] text-[#7a4206]' }
};

/** The baseline: the starting number, the period and count it came from, and the source. */
function BaselineFields({ form, set, record, legacy }) {
  // Board 15: how the number is measured sits with the baseline, under Count
  // and Total, instead of a separate "How it is measured" box.
  const percent = isPercent(form.unit);
  const locked = record?.status === 'verified';
  const worked = percentFrom(form.bl_count, form.bl_total);
  const status = record && BASELINE_STATUS[record.status];
  const max = today();
  return (
    <fieldset className="space-y-3 rounded-lg border border-[#cddcd7] bg-[#f9fbfa] p-4">
      <legend className="px-1 text-sm font-semibold text-[#2e4a44]">Baseline: where the starting number came from</legend>
      <p className="text-xs text-[#4a6660]">
        A period that has already happened, before the improvement work starts. Numbers only. Do not type client names,
        hospital numbers or other client details.
      </p>
      {status && (
        <p role="status" className={`rounded-md px-3 py-2 text-xs font-semibold ${status.className}`}>
          {status.text}
          {record.status === 'returned' && record.review_comment && <span className="block font-normal">M&E said: {record.review_comment}</span>}
        </p>
      )}
      {legacy != null && !record && (
        <p className="rounded-md bg-[#fff4e5] px-3 py-2 text-xs text-[#7a4206]">
          This objective was saved with a baseline of {legacy}. Enter the period and numbers it came from.
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <label className={label}>Period from
          <input type="date" max={max} disabled={locked} value={form.bl_start} onChange={set('bl_start')} className={`${field} w-44`} />
        </label>
        <label className={label}>to
          <input type="date" max={max} disabled={locked} value={form.bl_end} onChange={set('bl_end')} className={`${field} w-44`} />
        </label>
      </div>
      {percent ? (
        <div className="space-y-2">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className={label}>Count (numerator)
                <input type="number" min="0" inputMode="numeric" disabled={locked} value={form.bl_count} onChange={set('bl_count')} className={field} />
              </label>
              <input aria-label="Numerator definition" maxLength={300} value={form.numerator_definition} onChange={set('numerator_definition')}
                className={`${field} text-xs`} placeholder="What is counted, e.g. clients with a sample taken" />
            </div>
            <div className="space-y-1">
              <label className={label}>Total (denominator)
                <input type="number" min="1" inputMode="numeric" disabled={locked} value={form.bl_total} onChange={set('bl_total')} className={field} />
              </label>
              <input aria-label="Denominator definition" maxLength={300} value={form.denominator_definition} onChange={set('denominator_definition')}
                className={`${field} text-xs`} placeholder="Out of whom, e.g. clients due a viral load test" />
            </div>
          </div>
          <p aria-live="polite" className="inline-block rounded-lg bg-[#e3f2ed] px-3 py-2 text-sm font-semibold text-[#06695f]">
            {worked == null ? 'Baseline: enter both numbers' : `Baseline = ${worked}%`}
          </p>
        </div>
      ) : (
        <label className={label}>Baseline value ({form.unit.toLowerCase()})
          <input type="number" step="any" disabled={locked} value={form.baseline} onChange={set('baseline')} className={`${field} w-40`} />
        </label>
      )}
      {percent && <p className="text-xs text-[#4a6660]">For example, 124 clients had a sample taken out of 200 who were due.</p>}
      <label className={label}>Where did the numbers come from?
        <input maxLength={300} disabled={locked} value={form.bl_source} onChange={set('bl_source')} className={field}
          placeholder="For example: VL register, July to September 2026" />
      </label>
      <label className={label}>Note <span className="font-normal text-[#4a6660]">(optional)</span>
        <input maxLength={1000} disabled={locked} value={form.bl_note} onChange={set('bl_note')} className={field} />
      </label>
    </fieldset>
  );
}

function Editor({ api, plan, item, aiEnabled, onCancel, onSaved }) {
  const [form, setForm] = useState(() => toForm(item));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ai, setAi] = useState({ result: null, busy: false, error: '' });
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const record = item?.baseline_record || null;
  const baseline = baselineOf(form);
  // What the coach and the SMART check read: the baseline worked out from the count.
  const checked = { ...form, baseline: baseline == null ? '' : String(baseline) };
  const legacy = !record && item?.baseline != null ? formatValue(item.baseline, item.unit) : null;

  async function save(event) {
    event.preventDefault();
    if (form.bl_end && form.bl_end > today()) {
      setError('A baseline describes what already happened, so its period must end on or before today.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const data = await api(item ? `/cqi/objectives/${item.id}` : `/cqi/plans/${plan.id}/objectives`, {
        method: item ? 'PUT' : 'POST',
        body: JSON.stringify({
          ...toPayload(form),
          // How it is measured: saved, but not sent to the AI check.
          numerator_definition: form.numerator_definition.trim() || null,
          denominator_definition: form.denominator_definition.trim() || null,
          data_source: form.data_source.trim() || form.bl_source.trim() || null,
          baseline_record: record?.status !== 'verified' && hasBaselineEntry(form) ? {
            period_start: form.bl_start || null,
            period_end: form.bl_end || null,
            numerator: isPercent(form.unit) ? num(form.bl_count) : null,
            denominator: isPercent(form.unit) ? num(form.bl_total) : null,
            value: isPercent(form.unit) ? null : num(form.baseline),
            source_note: form.bl_source.trim(),
            note: form.bl_note.trim() || null
          } : null
        })
      });
      onSaved({ ...data.objective, smart_review: data.smart_review }, Boolean(item));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  async function askAi() {
    setAi({ result: ai.result, busy: true, error: '' });
    try {
      const result = await api(`/cqi/plans/${plan.id}/smart-ai`, { method: 'POST', body: JSON.stringify(toPayload(form)) });
      setAi({ result, busy: false, error: '' });
    } catch (err) {
      setAi({ result: ai.result, busy: false, error: err.message });
    }
  }

  return (
    <PopUp onClose={onCancel} labelledBy="objective-editor-title" className="w-[min(1120px,96vw)]">
    <form noValidate onSubmit={save} aria-label={item ? 'Edit objective' : 'New objective'} className="bg-white p-5">
      <div className="flex items-start justify-between gap-3">
        <h4 id="objective-editor-title" className="text-lg font-semibold text-[#17322d]">{item ? 'Edit objective' : 'New objective'}</h4>
        <CloseButton onClick={onCancel} />
      </div>
      <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <label className={label}>
            Objective statement
            <textarea rows={3} value={form.statement} onChange={set('statement')} className={field}
              placeholder="Increase ART appointment adherence among adults from 71% to 90% by 31 December 2026." />
          </label>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className={label}>Baseline
              <p className="mt-1 rounded-lg border border-dashed border-[#b4c9c3] bg-[#f7faf9] px-3 py-2 text-sm font-normal text-[#17322d]">
                {baseline == null ? <span className="text-[#4a6660]">Filled in below</span> : formatValue(baseline, form.unit)}
              </p>
            </div>
            <label className={label}>Target
              <input type="number" step="any" value={form.target} onChange={set('target')} className={field} />
            </label>
            <label className={label}>Unit
              <select value={form.unit} onChange={set('unit')} className={field}>
                {UNITS.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
              </select>
            </label>
            <label className={label}>Target date
              <input type="date" value={form.target_date} onChange={set('target_date')} className={field} />
            </label>
          </div>
          <BaselineFields form={form} set={set} record={record} legacy={legacy} />
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={label}>
              Why it is achievable
              <textarea rows={2} value={form.feasibility_evidence} onChange={set('feasibility_evidence')} className={field}
                placeholder="One sentence: staff, tools or past results" />
            </label>
            <label className={label}>
              Why it matters
              <textarea rows={2} value={form.relevance_rationale} onChange={set('relevance_rationale')} className={field}
                placeholder="One sentence: the effect on clients" />
            </label>
          </div>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={busy || !form.statement.trim()} className={primaryButton}>
              {busy ? 'Saving…' : item ? 'Save changes' : 'Save objective'}
            </button>
            <button type="button" onClick={onCancel} disabled={busy} className={secondaryButton}>Cancel</button>
          </div>
        </div>
        <div className="space-y-4">
          <CoachPanel form={checked} planTitle={plan.title} onUse={(statement) => setForm((prev) => ({ ...prev, statement }))} />
          <AiPanel
            enabled={aiEnabled}
            {...ai}
            disabled={!form.statement.trim()}
            onAsk={askAi}
            onUse={(statement) => setForm((prev) => ({ ...prev, statement }))}
          />
        </div>
      </div>
    </form>
    </PopUp>
  );
}

function CoachSummary({ item, planTitle }) {
  const coach = coachObjective(toForm(item), { planTitle });
  const notes = Object.values(coach.criteria).flatMap((c) => c.notes);
  if (!notes.length) return null;
  return (
    <details className="mt-3 rounded-lg bg-[#f7faf9] px-3 py-2 text-sm">
      <summary className={`cursor-pointer font-semibold ${coach.problems ? 'text-[#8a4b08]' : 'text-[#4d6660]'}`}>
        Coach: {coach.summary}
      </summary>
      <ul className="mt-2 space-y-1">
        {notes.map((note) => <CoachNote key={note.text} note={note} />)}
      </ul>
    </details>
  );
}

const NOTE_STATUS = { submitted: 'waiting for M&E', verified: 'verified by M&E', returned: 'returned by M&E' };

function BaselineNote({ record }) {
  if (!record) return <span className="font-semibold text-[#8a4b08]">Baseline numbers not entered yet</span>;
  const count = record.denominator != null ? `${Number(record.numerator)} of ${Number(record.denominator)}, ` : '';
  return (
    <span className="text-[#4d6660]">
      Baseline from {count}{formatLongDate(record.period_start)} to {formatLongDate(record.period_end)} ({record.source_note}), {NOTE_STATUS[record.status] || record.status}
    </span>
  );
}

function ObjectiveCard({ api, item, index, activityCount, actionsPath, canEdit, onEdit, onDeleted, planTitle }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function remove() {
    setBusy(true);
    setError('');
    try {
      await api(`/cqi/objectives/${item.id}`, { method: 'DELETE' });
      onDeleted(`Objective ${index + 1} deleted.`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
      setConfirming(false);
    }
  }

  const baseline = formatValue(item.baseline, item.unit);
  const target = formatValue(item.target, item.unit);
  const date = formatLongDate(item.target_date);
  return (
    <article className="rounded-xl border border-[#cddcd7] bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#4a6660]">Objective {index + 1}</p>
          <SmartBadges checks={item.smart_review?.checks} />
        </div>
        {canEdit && !confirming && (
          <div className="flex gap-2">
            <button type="button" onClick={onEdit} aria-label={`Edit objective ${index + 1}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#cddcd7] px-3 py-1.5 text-sm font-semibold text-[#087f73] hover:bg-[#f3f8f6]">
              <Pencil aria-hidden="true" className="h-3.5 w-3.5" /> Edit
            </button>
            <button type="button" onClick={() => setConfirming(true)} aria-label={`Delete objective ${index + 1}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#cddcd7] px-3 py-1.5 text-sm font-semibold text-[#8f2b1c] hover:bg-[#fdf3f1]">
              <Trash2 aria-hidden="true" className="h-3.5 w-3.5" /> Delete
            </button>
          </div>
        )}
      </div>
      {confirming && (
        <div role="alertdialog" aria-label={`Delete objective ${index + 1}?`} className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-[#fdf3f1] p-3 text-sm">
          <span className="text-[#8f2b1c]">Delete this objective? This cannot be undone.</span>
          <button type="button" disabled={busy} onClick={remove} className="rounded-lg bg-[#a33a28] px-3 py-1.5 font-semibold text-white disabled:opacity-60">
            {busy ? 'Deleting…' : 'Yes, delete'}
          </button>
          <button type="button" disabled={busy} onClick={() => setConfirming(false)} className="rounded-lg border border-[#b4c9c3] bg-white px-3 py-1.5 font-semibold text-[#2e4a44]">Cancel</button>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      <p className="mt-2 whitespace-pre-wrap font-semibold text-[#17322d]">{item.statement}</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-[#2e4a44]">
        <span>
          <span className="text-[#4a6660]">Baseline</span> <b>{baseline ?? 'not set'}</b>
          {' '}<span className="mx-1 text-[#5f7a74]">→</span>{' '}
          <span className="text-[#4a6660]">Target</span> <b>{target ?? 'not set'}</b>
        </span>
        <span><span className="text-[#4a6660]">By</span> <b>{date ?? 'no date'}</b></span>
        <BaselineNote record={item.baseline_record} />
        {activityCount
          ? <span className="text-[#4d6660]">{activityCount} {activityCount === 1 ? 'activity' : 'activities'}</span>
          : <Link to={actionsPath} className="font-semibold text-[#8a4b08] hover:underline">No activity yet</Link>}
      </div>
      <CoachSummary item={item} planTitle={planTitle} />
      {(item.numerator_definition || item.denominator_definition || item.data_source) && (
        <p className="mt-3 border-t border-[#e0e9e6] pt-3 text-sm text-[#2e4a44]">
          <span className="text-xs font-semibold uppercase tracking-wide text-[#4a6660]">How it is measured </span>
          {[item.numerator_definition, item.denominator_definition && `out of ${item.denominator_definition.charAt(0).toLowerCase()}${item.denominator_definition.slice(1)}`].filter(Boolean).join(', ')}
          {item.data_source ? ` · Source: ${item.data_source}` : ''}
        </p>
      )}
      {(item.feasibility_evidence || item.relevance_rationale) && (
        <dl className="mt-3 grid gap-3 border-t border-[#e0e9e6] pt-3 text-sm sm:grid-cols-2">
          {item.feasibility_evidence && (
            <div><dt className="text-xs font-semibold uppercase tracking-wide text-[#4a6660]">Why it is achievable</dt><dd className="mt-0.5 text-[#2e4a44]">{item.feasibility_evidence}</dd></div>
          )}
          {item.relevance_rationale && (
            <div><dt className="text-xs font-semibold uppercase tracking-wide text-[#4a6660]">Why it matters</dt><dd className="mt-0.5 text-[#2e4a44]">{item.relevance_rationale}</dd></div>
          )}
        </dl>
      )}
    </article>
  );
}

export default function ObjectivesTab({ api, plan, objectives, loading, error, actions, canEdit, aiEnabled, actionsPath, onSaved }) {
  // null = nothing open, 'new' = adding, otherwise the id being edited.
  const [editing, setEditing] = useState(null);
  const [message, setMessage] = useState('');

  const saved = (objective, isEdit) => {
    setEditing(null);
    setMessage(isEdit ? 'Objective updated.' : 'Objective added.');
    onSaved(objective, isEdit);
  };
  const open = (target) => {
    setMessage('');
    setEditing(target);
  };
  const activityCount = (id) => actions.filter((a) => String(a.objective_id) === String(id)).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-[#17322d]">SMART Objectives</h3>
          <p className="text-sm text-[#4a6660]">
            Specific, Measurable, Achievable, Relevant and Time-bound. Every objective needs a baseline, a target and a date.
          </p>
        </div>
        {canEdit && editing === null && (
          <button type="button" onClick={() => open('new')} className={`${primaryButton} inline-flex items-center gap-1.5`}>
            <Plus aria-hidden="true" className="h-4 w-4" /> Add objective
          </button>
        )}
      </div>

      {message && <p role="status" className="rounded-lg bg-[#e6f4f0] p-3 text-sm text-[#064b3e]">{message}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {loading && <p role="status" className="text-sm text-[#4a6660]">Loading objectives…</p>}

      {editing === 'new' && (
        <Editor api={api} plan={plan} aiEnabled={aiEnabled} onCancel={() => setEditing(null)} onSaved={saved} />
      )}

      {!loading && !objectives.length && editing !== 'new' && (
        <div className="rounded-xl border border-dashed border-[#b4c9c3] bg-white p-8 text-center text-sm text-[#4a6660]">
          No objectives yet.{canEdit ? ' Add the first one: what will improve, from what baseline, to what target, by when.' : ''}
        </div>
      )}

      {objectives.filter((item) => editing === item.id).map((item) => (
        <Editor key={item.id} api={api} plan={plan} item={item} aiEnabled={aiEnabled} onCancel={() => setEditing(null)} onSaved={saved} />
      ))}

      {objectives.map((item, index) => (
        <ObjectiveCard
          key={item.id}
          item={item}
          index={index}
          activityCount={activityCount(item.id)}
          actionsPath={actionsPath}
          canEdit={canEdit && editing === null}
          onEdit={() => open(item.id)}
          onDeleted={(text) => { setMessage(text); onSaved(null, false); }}
          api={api}
          planTitle={plan.title}
        />
      ))}
    </div>
  );
}
