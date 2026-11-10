import { useState } from 'react';
import { Check, FlaskConical } from 'lucide-react';
import {
  DECISIONS,
  EXPECTATIONS,
  EXPECTATION_LABEL,
  STEP_LABEL,
  STEP_ORDER,
  countText,
  cycleDates,
  percent
} from '../../lib/pdsa.js';

// The PDSA log under one activity on the Action Plans tab. The Focal Person
// and the activity's responsible person write cycles; everyone else reads.
// PDSA never changes the activity's status by itself: after Abandon the
// screen asks whether to cancel the activity too.

const field = 'mt-1 w-full rounded-lg border border-[#c9d8d4] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/15';
const labelCss = 'block text-sm font-semibold text-[#2e4a44]';
const primaryButton = 'rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066a60] disabled:cursor-not-allowed disabled:bg-[#b9cec9]';
const secondaryButton = 'rounded-lg border border-[#c9d8d4] bg-white px-4 py-2 text-sm font-semibold text-[#2e4a44] hover:bg-[#f3f8f6] disabled:opacity-60';

const FIELDS = [
  'plan_text', 'prediction', 'measure', 'started_on', 'ended_on', 'do_text',
  'result_numerator', 'result_denominator', 'expectation', 'study_text', 'decision', 'act_text'
];

function draftFrom(cycle) {
  const draft = {};
  for (const key of FIELDS) draft[key] = cycle?.[key] == null ? '' : String(cycle[key]);
  return draft;
}

function payloadFrom(draft) {
  const body = {};
  for (const key of FIELDS) {
    const value = draft[key];
    if (key === 'result_numerator' || key === 'result_denominator') {
      body[key] = value === '' ? null : Number(value);
    } else {
      body[key] = value === '' ? null : value;
    }
  }
  return body;
}

function errorList(err) {
  const problems = err?.data?.problems;
  return Array.isArray(problems) && problems.length ? problems : [err?.message || 'Could not save.'];
}

function StepBox({ step, children, tone = '' }) {
  return (
    <div className={`rounded-lg border border-[#e3ece9] px-3 py-2.5 ${tone}`}>
      <p className="text-xs font-bold uppercase tracking-wide text-[#087f73]">{step}</p>
      <div className="mt-1 text-sm leading-relaxed text-[#17322d]">{children}</div>
    </div>
  );
}

const empty = <span className="text-[#65857e]">Not recorded yet.</span>;

function PlanText({ cycle }) {
  if (!cycle.plan_text && !cycle.prediction && !cycle.measure) return empty;
  return (
    <>
      {cycle.plan_text && <p><strong>What we will try:</strong> {cycle.plan_text}</p>}
      {cycle.prediction && <p><strong>We expect:</strong> {cycle.prediction}</p>}
      {cycle.measure && <p><strong>We will count:</strong> {cycle.measure}</p>}
    </>
  );
}

function StudyText({ cycle }) {
  const count = countText(cycle);
  if (!count && !cycle.study_text && !cycle.expectation) return empty;
  return (
    <>
      {count && <p><strong>{count}</strong>{cycle.expectation ? `. ${EXPECTATION_LABEL[cycle.expectation]}.` : ''}</p>}
      {!count && cycle.expectation && <p>{EXPECTATION_LABEL[cycle.expectation]}.</p>}
      {cycle.study_text && <p>{cycle.study_text}</p>}
    </>
  );
}

function ActText({ cycle }) {
  if (!cycle.decision && !cycle.act_text) return empty;
  return (
    <>
      {cycle.decision && <p><strong>{DECISIONS[cycle.decision].label}.</strong></p>}
      {cycle.act_text && <p>{cycle.act_text}</p>}
    </>
  );
}

function DecisionBadge({ decision }) {
  if (!decision) return null;
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${DECISIONS[decision].style}`}>{DECISIONS[decision].label}</span>;
}

/** One line that says what a finished cycle found. */
function finishedSummary(cycle) {
  const parts = [];
  const count = countText(cycle);
  if (count) parts.push(`${count}${cycle.measure ? ` (${cycle.measure})` : ''}`);
  if (cycle.expectation) parts.push(EXPECTATION_LABEL[cycle.expectation]);
  if (cycle.act_text) parts.push(`Next: ${cycle.act_text}`);
  return parts.join('. ');
}

function FinishedCycle({ cycle }) {
  const [open, setOpen] = useState(false);
  const dates = cycleDates(cycle);
  return (
    <div className="space-y-2.5 rounded-xl border border-[#dde7e4] bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-bold text-[#17322d]">Cycle {cycle.cycle_no}{dates ? ` · ${dates}` : ''}</p>
        <div className="flex items-center gap-2">
          <DecisionBadge decision={cycle.decision} />
          <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={`${secondaryButton} py-1.5`}>
            {open ? 'Hide details' : 'Show details'}
          </button>
        </div>
      </div>
      <p className="text-sm leading-relaxed text-[#2e4a44]">{finishedSummary(cycle) || 'Finished.'}</p>
      {open && (
        <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-4">
          <StepBox step="Plan"><PlanText cycle={cycle} /></StepBox>
          <StepBox step="Do">{cycle.do_text || empty}</StepBox>
          <StepBox step="Study"><StudyText cycle={cycle} /></StepBox>
          <StepBox step="Act"><ActText cycle={cycle} /></StepBox>
        </div>
      )}
    </div>
  );
}

function Stepper({ status, cycleNo }) {
  const at = STEP_ORDER.indexOf(status);
  return (
    <ol aria-label={`Cycle ${cycleNo} steps`} className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
      {['plan', 'do', 'study', 'act'].map((step, i) => {
        const done = i < at;
        const current = i === at;
        return (
          <li
            key={step}
            aria-current={current ? 'step' : undefined}
            className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-semibold ${current ? 'bg-[#0f3d36] text-white' : done ? 'bg-[#e6f4f0] text-[#064b3e]' : 'bg-[#f1f4f3] text-[#4d6660]'}`}
          >
            <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-xs ${current ? 'bg-white text-[#0f3d36]' : done ? 'bg-[#087f73] text-white' : 'bg-[#dfe7e4] text-[#4d6660]'}`}>
              {done ? <Check aria-hidden="true" className="h-3 w-3" /> : i + 1}
            </span>
            {STEP_LABEL[step]}
            {done && <span className="sr-only">(done)</span>}
          </li>
        );
      })}
    </ol>
  );
}

function PlanFields({ draft, set, idPrefix }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label htmlFor={`${idPrefix}-plan`} className={labelCss}>What will you try, with whom, and where?</label>
        <textarea id={`${idPrefix}-plan`} rows={2} value={draft.plan_text} onChange={set('plan_text')} className={field}
          placeholder="For example: a phlebotomist sits in consulting room 2 on Tuesday clinic and bleeds every due client." />
      </div>
      <div>
        <label htmlFor={`${idPrefix}-prediction`} className={labelCss}>What do you expect to happen?</label>
        <input id={`${idPrefix}-prediction`} value={draft.prediction} onChange={set('prediction')} className={field}
          placeholder="For example: 85% of due clients bled on the day" />
      </div>
      <div>
        <label htmlFor={`${idPrefix}-measure`} className={labelCss}>What will you count?</label>
        <input id={`${idPrefix}-measure`} value={draft.measure} onChange={set('measure')} className={field}
          placeholder="For example: due clients seen, and samples taken" />
      </div>
      <div>
        <label htmlFor={`${idPrefix}-start`} className={labelCss}>Start <span className="font-normal text-[#65857e]">(optional)</span></label>
        <input id={`${idPrefix}-start`} type="date" value={draft.started_on} onChange={set('started_on')} className={field} />
      </div>
      <div>
        <label htmlFor={`${idPrefix}-end`} className={labelCss}>End <span className="font-normal text-[#65857e]">(optional)</span></label>
        <input id={`${idPrefix}-end`} type="date" value={draft.ended_on} onChange={set('ended_on')} className={field} />
      </div>
    </div>
  );
}

function Problems({ problems }) {
  if (!problems.length) return null;
  return (
    <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
      {problems.length === 1 ? problems[0] : (
        <ul className="list-disc space-y-0.5 pl-5">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
      )}
    </div>
  );
}

/** The form for the step the open cycle is at. */
function StepForm({ api, cycle, earlier, onSaved, onRemoved }) {
  const [draft, setDraft] = useState(() => draftFrom(cycle));
  const [busy, setBusy] = useState('');
  const [problems, setProblems] = useState([]);
  const [saved, setSaved] = useState('');
  const step = cycle.status;
  const idPrefix = `pdsa-${cycle.id}`;
  const set = (key) => (event) => {
    setSaved('');
    setDraft((d) => ({ ...d, [key]: event.target.value }));
  };
  const pick = (key, value) => {
    setSaved('');
    setDraft((d) => ({ ...d, [key]: value }));
  };

  async function save(move) {
    setBusy(move || 'save');
    setProblems([]);
    setSaved('');
    try {
      const result = await api(`/cqi/pdsa/${cycle.id}`, {
        method: 'PUT',
        body: { ...payloadFrom(draft), ...(move ? { move } : {}) }
      });
      if (!move) setSaved('Saved.');
      onSaved(result.cycle, move);
    } catch (err) {
      setProblems(errorList(err));
    } finally {
      setBusy('');
    }
  }

  async function remove() {
    setBusy('delete');
    setProblems([]);
    try {
      await api(`/cqi/pdsa/${cycle.id}`, { method: 'DELETE' });
      onRemoved();
    } catch (err) {
      setProblems(errorList(err));
      setBusy('');
    }
  }

  const num = draft.result_numerator === '' ? null : Number(draft.result_numerator);
  const den = draft.result_denominator === '' ? null : Number(draft.result_denominator);
  const pct = num != null && den ? percent(num, den) : null;
  const history = [
    ...earlier.filter((c) => countText(c)).map((c) => `Cycle ${c.cycle_no}: ${countText(c)}`),
    cycle.prediction ? `You expected: ${cycle.prediction}` : null
  ].filter(Boolean);

  const titles = {
    plan: 'Plan: what will you try?',
    do: 'Do: what happened when you tried it?',
    study: 'Study: what did the numbers show?',
    act: 'Act: what will you do with this change?'
  };
  const nextLabel = { plan: 'Save and go to Do', do: 'Save and go to Study', study: 'Save and go to Act', act: `Finish cycle ${cycle.cycle_no}` };

  return (
    <div className="space-y-3 rounded-xl border border-[#c9d8d4] bg-white p-4">
      <h5 className="font-semibold text-[#17322d]">{titles[step]}</h5>

      {step === 'plan' && <PlanFields draft={draft} set={set} idPrefix={idPrefix} />}

      {step === 'do' && (
        <div>
          <label htmlFor={`${idPrefix}-do`} className={labelCss}>What happened? Note anything that did not go as planned.</label>
          <textarea id={`${idPrefix}-do`} rows={3} value={draft.do_text} onChange={set('do_text')} className={field}
            placeholder="For example: ran on 4 clinic days. The phlebotomist was called to the lab twice, so 3 clients were missed." />
        </div>
      )}

      {step === 'study' && (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor={`${idPrefix}-num`} className={labelCss}>Count</label>
              <input id={`${idPrefix}-num`} type="number" min="0" inputMode="numeric" value={draft.result_numerator}
                onChange={set('result_numerator')} className={`${field} w-28`} />
            </div>
            <span className="pb-2.5 text-sm text-[#4d6660]">of</span>
            <div>
              <label htmlFor={`${idPrefix}-den`} className={labelCss}>Total</label>
              <input id={`${idPrefix}-den`} type="number" min="1" inputMode="numeric" value={draft.result_denominator}
                onChange={set('result_denominator')} className={`${field} w-28`} />
            </div>
            <p aria-live="polite" className="rounded-lg bg-[#e6f4f0] px-3 py-2 text-base font-bold text-[#064b3e]">= {pct == null ? '–' : `${pct}%`}</p>
            {history.length > 0 && <p className="pb-2 text-sm text-[#4d6660]">{history.join('. ')}.</p>}
          </div>
          {cycle.measure && <p className="text-xs text-[#65857e]">You said you would count: {cycle.measure}</p>}
          <fieldset>
            <legend className={labelCss}>Compared with what you expected</legend>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {EXPECTATIONS.map(([value, text]) => (
                <button key={value} type="button" aria-pressed={draft.expectation === value} onClick={() => pick('expectation', value)}
                  className={`rounded-lg border px-3.5 py-2 text-sm font-semibold ${draft.expectation === value ? 'border-[#087f73] bg-[#e6f4f0] text-[#064b3e]' : 'border-[#c9d8d4] bg-white text-[#17322d] hover:bg-[#f3f8f6]'}`}>
                  {text}
                </button>
              ))}
            </div>
          </fieldset>
          <div>
            <label htmlFor={`${idPrefix}-study`} className={labelCss}>What did you learn?</label>
            <textarea id={`${idPrefix}-study`} rows={3} value={draft.study_text} onChange={set('study_text')} className={field} />
          </div>
        </>
      )}

      {step === 'act' && (
        <>
          <fieldset>
            <legend className="sr-only">Decision</legend>
            <div className="grid gap-2.5 md:grid-cols-3">
              {Object.entries(DECISIONS).map(([value, d]) => {
                const on = draft.decision === value;
                return (
                  <button key={value} type="button" aria-pressed={on} onClick={() => pick('decision', value)}
                    className={`rounded-xl border-2 p-3 text-left ${on ? `border-[#087f73] ${d.style.split(' ')[0]}` : 'border-[#dde7e4] bg-white hover:border-[#9fd0c5]'}`}>
                    <span className="block font-bold text-[#17322d]">{d.label}</span>
                    <span className="mt-1 block text-sm leading-snug text-[#4d6660]">{d.text}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>
          <div>
            <label htmlFor={`${idPrefix}-act`} className={labelCss}>
              {draft.decision === 'abandon' ? 'Why are you stopping it?' : draft.decision === 'adopt' ? 'How will it become routine?' : 'Next step'}
            </label>
            <textarea id={`${idPrefix}-act`} rows={2} value={draft.act_text} onChange={set('act_text')} className={field} />
            {draft.decision === 'adapt' && <p className="mt-1 text-xs text-[#65857e]">What you write here fills in the next cycle's plan.</p>}
          </div>
        </>
      )}

      <Problems problems={problems} />
      {saved && <p role="status" className="text-sm text-[#064b3e]">{saved}</p>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {step === 'plan' ? (
            <button type="button" disabled={Boolean(busy)} onClick={remove} className={`${secondaryButton} text-[#8f2b1c]`}>
              {busy === 'delete' ? 'Removing…' : 'Remove this cycle'}
            </button>
          ) : (
            <button type="button" disabled={Boolean(busy)} onClick={() => save('back')} className={secondaryButton}>
              Back to {STEP_LABEL[STEP_ORDER[STEP_ORDER.indexOf(step) - 1]]}
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={Boolean(busy)} onClick={() => save(null)} className={secondaryButton}>
            {busy === 'save' ? 'Saving…' : 'Save'}
          </button>
          <button type="button" disabled={Boolean(busy) || (step === 'act' && !draft.decision)} onClick={() => save('next')} className={primaryButton}>
            {busy === 'next' ? 'Saving…' : nextLabel[step]}
          </button>
        </div>
      </div>
    </div>
  );
}

function OpenCycle({ api, cycle, earlier, canWrite, onSaved, onRemoved }) {
  const dates = cycleDates(cycle);
  const at = STEP_ORDER.indexOf(cycle.status);
  // Writers see the steps already done; readers also see the step in hand.
  const shown = ['plan', 'do', 'study', 'act'].filter((_, i) => (canWrite ? i < at : i <= at));
  return (
    <div className="space-y-3 rounded-xl border-2 border-[#087f73] bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-bold text-[#17322d]">Cycle {cycle.cycle_no}{dates ? ` · ${dates}` : ''}</p>
        <span className="rounded-full bg-[#e8f0fb] px-2.5 py-0.5 text-xs font-bold text-[#1d4f91]">Now at: {STEP_LABEL[cycle.status]}</span>
      </div>
      <Stepper status={cycle.status} cycleNo={cycle.cycle_no} />
      {shown.length > 0 && (
        <div className="grid gap-2.5 md:grid-cols-2">
          {shown.includes('plan') && <StepBox step="Plan"><PlanText cycle={cycle} /></StepBox>}
          {shown.includes('do') && <StepBox step="Do">{cycle.do_text || empty}</StepBox>}
          {shown.includes('study') && <StepBox step="Study"><StudyText cycle={cycle} /></StepBox>}
          {shown.includes('act') && <StepBox step="Act"><ActText cycle={cycle} /></StepBox>}
        </div>
      )}
      {canWrite ? (
        <StepForm key={`${cycle.id}-${cycle.status}`} api={api} cycle={cycle} earlier={earlier} onSaved={onSaved} onRemoved={onRemoved} />
      ) : (
        <p className="text-sm text-[#4d6660]">
          The facility team is at the {STEP_LABEL[cycle.status]} step of this cycle. You will see each step here as they record it.
        </p>
      )}
    </div>
  );
}

/** The Plan form for a cycle that does not exist yet. */
function NewCycle({ api, item, cycleNo, from, onStarted, onCancel }) {
  const [draft, setDraft] = useState(() => ({
    ...draftFrom(null),
    plan_text: from?.decision === 'adapt' ? from.act_text || '' : '',
    measure: from?.measure || ''
  }));
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState([]);
  const set = (key) => (event) => setDraft((d) => ({ ...d, [key]: event.target.value }));

  async function start() {
    setBusy(true);
    setProblems([]);
    const body = payloadFrom(draft);
    let created = null;
    try {
      created = (await api(`/cqi/actions/${item.id}/pdsa`, { method: 'POST', body })).cycle;
      // A complete plan moves straight on to Do; an incomplete one stays at Plan.
      const moved = await api(`/cqi/pdsa/${created.id}`, { method: 'PUT', body: { move: 'next' } });
      onStarted(moved.cycle, `Cycle ${cycleNo} started. Record what happens under Do.`);
    } catch (err) {
      if (created) onStarted(created, `Cycle ${cycleNo} saved at Plan. ${errorList(err).join(' ')}`);
      else setProblems(errorList(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 rounded-xl border-2 border-[#087f73] bg-white p-4">
      <p className="font-bold text-[#17322d]">Cycle {cycleNo} · Plan</p>
      {from?.decision === 'adapt' && from.act_text && (
        <p className="text-sm text-[#4d6660]">Filled in from cycle {from.cycle_no}'s next step. Change what you need, then start.</p>
      )}
      <PlanFields draft={draft} set={set} idPrefix={`new-${item.id}`} />
      <Problems problems={problems} />
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" disabled={busy} onClick={onCancel} className={secondaryButton}>Cancel</button>
        <button type="button" disabled={busy} onClick={start} className={primaryButton}>
          {busy ? 'Starting…' : 'Save plan and start the test'}
        </button>
      </div>
    </div>
  );
}

/** After Abandon: ask whether the activity should be cancelled too. */
function CancelPrompt({ api, item, cycleNo, isFocal, onDone }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function cancelActivity() {
    setBusy(true);
    setError('');
    try {
      await api(`/cqi/actions/${item.id}/updates`, {
        method: 'POST',
        body: {
          progress_percent: Number(item.progress_percent ?? item.validated_progress_percent ?? 0),
          notes: `Cancelled after PDSA cycle ${cycleNo} was abandoned.`,
          status: 'cancelled'
        }
      });
      onDone(`${item.reference_no} is now cancelled. The PDSA record stays, so the team can see why.`, true);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div role="alertdialog" aria-label="Also cancel this activity?" className="space-y-2 rounded-xl border border-[#f1d6a4] bg-[#fff8ec] p-4 text-sm text-[#6b3a06]">
      <p className="font-semibold">Also cancel this activity?</p>
      {isFocal ? (
        <>
          <p>You abandoned this change. Cancelling the activity takes it out of the plan's progress. You can still see the PDSA record.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={cancelActivity} className="rounded-lg bg-[#a33a28] px-4 py-2 font-semibold text-white disabled:opacity-60">
              {busy ? 'Cancelling…' : 'Yes, cancel it'}
            </button>
            <button type="button" disabled={busy} onClick={() => onDone('', false)} className={secondaryButton}>No, keep it</button>
          </div>
        </>
      ) : (
        <>
          <p>Only the Facility Focal Person can cancel an activity. Tell them the change was abandoned so they can decide.</p>
          <button type="button" onClick={() => onDone('', false)} className={secondaryButton}>OK</button>
        </>
      )}
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </div>
  );
}

export default function PdsaLog({ api, item, cycles, canWrite, isFocal, onChanged }) {
  const [starting, setStarting] = useState(false);
  const [message, setMessage] = useState('');
  const [askCancel, setAskCancel] = useState(null);

  const last = cycles[cycles.length - 1] || null;
  const openCycle = last && last.status !== 'completed' ? last : null;
  const finished = cycles.filter((c) => c.status === 'completed');
  const closedActivity = ['completed', 'cancelled'].includes(item.status);
  const canStart = canWrite && !openCycle && !closedActivity && !starting;

  if (!cycles.length && !canWrite) return null;
  if (!cycles.length && closedActivity) return null;

  const startLabel = !last
    ? 'Test this change with PDSA'
    : last.decision === 'adapt'
      ? `Start cycle ${last.cycle_no + 1} with the changes`
      : `Start cycle ${last.cycle_no + 1}`;

  function saved(cycle) {
    setMessage('');
    if (cycle.status === 'completed') {
      setMessage(cycle.decision === 'adopt'
        ? `Cycle ${cycle.cycle_no} finished. The change is adopted: keep reporting progress as usual.`
        : cycle.decision === 'adapt'
          ? `Cycle ${cycle.cycle_no} finished. Start the next cycle when you are ready.`
          : `Cycle ${cycle.cycle_no} finished.`);
      if (cycle.decision === 'abandon' && !closedActivity) setAskCancel(cycle.cycle_no);
    }
    onChanged(false);
  }

  return (
    <section aria-label={`PDSA log for ${item.title}`} className="mt-4 space-y-3 border-t border-[#dde7e4] pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="flex items-center gap-1.5 text-sm font-semibold text-[#17322d]">
          <FlaskConical aria-hidden="true" className="h-4 w-4 text-[#087f73]" />
          {cycles.length ? `PDSA log · ${cycles.length} ${cycles.length === 1 ? 'cycle' : 'cycles'}` : 'PDSA test'}
        </h4>
        {canStart && (
          <button type="button" onClick={() => { setMessage(''); setStarting(true); }}
            className={last?.decision === 'adapt' ? primaryButton : 'rounded-lg border border-[#9fd0c5] bg-[#e6f4f0] px-4 py-2 text-sm font-semibold text-[#064b3e] hover:bg-[#d9efe9]'}>
            {startLabel}
          </button>
        )}
      </div>
      {!cycles.length && !starting && (
        <p className="text-sm text-[#65857e]">
          Not sure this change will work? Test it on a few clients first. Routine activities need no PDSA.
        </p>
      )}
      {message && <p role="status" className="rounded-lg bg-[#e6f4f0] p-3 text-sm text-[#064b3e]">{message}</p>}

      {finished.map((cycle) => <FinishedCycle key={cycle.id} cycle={cycle} />)}

      {askCancel && (
        <CancelPrompt
          api={api}
          item={item}
          cycleNo={askCancel}
          isFocal={isFocal}
          onDone={(text, changed) => {
            setAskCancel(null);
            if (text) setMessage(text);
            if (changed) onChanged(true);
          }}
        />
      )}

      {openCycle && (
        <OpenCycle
          api={api}
          cycle={openCycle}
          earlier={finished}
          canWrite={canWrite}
          onSaved={saved}
          onRemoved={() => { setMessage(`Cycle ${openCycle.cycle_no} removed.`); onChanged(false); }}
        />
      )}

      {starting && (
        <NewCycle
          api={api}
          item={item}
          cycleNo={(last?.cycle_no ?? 0) + 1}
          from={last}
          onCancel={() => setStarting(false)}
          onStarted={(cycle, text) => { setStarting(false); setMessage(text); onChanged(false); }}
        />
      )}
    </section>
  );
}
