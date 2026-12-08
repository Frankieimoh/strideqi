import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, HelpCircle, Network, Pencil, Plus, Trash2, X } from 'lucide-react';
import { CAUSE_CATEGORIES, repeatsProblem } from '../../lib/rootCauses.js';

const field = 'mt-1 w-full rounded-lg border border-[#b4c9c3] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/15';
const label = 'block text-sm font-semibold text-[#2e4a44]';
const primaryButton = 'rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066a60] disabled:cursor-not-allowed disabled:bg-[#b9cec9]';
const secondaryButton = 'rounded-lg border border-[#b4c9c3] bg-white px-4 py-2 text-sm font-semibold text-[#2e4a44] hover:bg-[#f3f8f6] disabled:opacity-60';
const smallButton = 'inline-flex items-center gap-1.5 rounded-lg border border-[#cddcd7] px-2.5 py-1.5 text-xs font-semibold hover:bg-[#f3f8f6] disabled:opacity-60';

// The guide opens by itself the first few times someone visits the tab.
const GUIDE_KEY = 'ecews_cqi_root_cause_guide_views';
const GUIDE_AUTO_OPEN = 3;

function guideStartsOpen() {
  try {
    const views = Number(localStorage.getItem(GUIDE_KEY) || 0);
    localStorage.setItem(GUIDE_KEY, String(views + 1));
    return views < GUIDE_AUTO_OPEN;
  } catch {
    return false;
  }
}

function Guide({ examplePath, onHide }) {
  return (
    <section aria-labelledby="rc-guide-title" className="rounded-xl border border-[#9fd0c5] bg-[#f2faf7] p-5">
      <div className="grid gap-6 lg:grid-cols-3">
        <div>
          <h4 id="rc-guide-title" className="font-semibold text-[#064b3e]">What is a root cause?</h4>
          <p className="mt-2 text-sm leading-6 text-[#2e4a44]">
            The <strong>problem</strong> is what you see in the numbers: only 60% of clients due a viral load test had a sample taken.
          </p>
          <p className="mt-2 text-sm leading-6 text-[#2e4a44]">
            A <strong>root cause</strong> is why it happens: nobody prints the list of clients who are due.
          </p>
          <p className="mt-2 text-sm leading-6 text-[#2e4a44]">
            If you only work on the problem (&ldquo;sensitise staff&rdquo;), the gap comes back. If you fix the cause
            (&ldquo;print the list every Friday&rdquo;), the numbers move.
          </p>
        </div>
        <div>
          <h4 className="font-semibold text-[#064b3e]">How to fill this tab</h4>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm leading-6 text-[#2e4a44]">
            <li>Sit with your CQI team and read the problem statement together.</li>
            <li>Go through each category and ask &ldquo;why does this happen here?&rdquo;. Write each answer as a short cause.</li>
            <li>Keep asking &ldquo;why?&rdquo; until you reach something your facility can change.</li>
            <li>Tick <strong>Priority</strong> for the causes with the biggest effect that your team can act on.</li>
            <li>On Action Plans, give every priority cause at least one activity.</li>
          </ol>
        </div>
        <div className="rounded-lg border border-[#cddcd7] bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#4d6660]">Short example: asking why</p>
          <p className="mt-2 text-sm leading-6 text-[#2e4a44]">
            <strong>Why</strong> were samples not taken? Clients left without being bled.<br />
            <strong>Why?</strong> The clinician did not send them to the lab.<br />
            <strong>Why?</strong> Nobody knew which clients were due.<br />
            <strong>Why?</strong> The due list is not printed before clinic day.
          </p>
          <p className="mt-2 text-sm leading-6 text-[#2e4a44]">The last answer is the root cause, filed under <em>Processes and methods</em>.</p>
          {examplePath && (
            <Link to={examplePath} className="mt-2 inline-block text-sm font-semibold text-[#087f73] hover:underline">
              Open the full worked example plan
            </Link>
          )}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#c9e3dc] pt-3">
        <p className="text-xs text-[#4d6660]">This guide opens by itself the first few times. Bring it back any time with &ldquo;What is a root cause?&rdquo;.</p>
        <button type="button" onClick={onHide} className={secondaryButton}>Got it, hide the guide</button>
      </div>
    </section>
  );
}

function CauseDot({ priority }) {
  return (
    <span
      aria-hidden="true"
      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full border ${priority ? 'border-[#087f73] bg-[#087f73]' : 'border-[#8fb3aa] bg-white'}`}
    />
  );
}

function FishboneCard({ category, causes }) {
  return (
    <div className="min-h-[120px] rounded-lg border border-[#b4c9c3] bg-white p-3">
      <p className="text-xs font-bold text-[#0f3d36]">{category.label}</p>
      <ul className="mt-2 space-y-1.5">
        {causes.map((c) => (
          <li key={c.id} className={`flex gap-1.5 text-xs leading-snug ${c.is_priority ? 'font-semibold text-[#17322d]' : 'text-[#4d6660]'}`}>
            <CauseDot priority={c.is_priority} />
            <span><span className="text-[#4a6660]">{c.code}</span> {c.statement}</span>
          </li>
        ))}
        {!causes.length && <li className="text-xs text-[#4a6660]">No causes yet</li>}
      </ul>
    </div>
  );
}

// Categories as boxes above and below a spine that points at the problem.
function Fishbone({ causes, problem }) {
  const byCategory = (value) => causes.filter((c) => c.category === value);
  const top = CAUSE_CATEGORIES.slice(0, 4);
  const bottom = CAUSE_CATEGORIES.slice(4);
  return (
    <figure aria-label="Fishbone diagram of the root causes" className="hidden rounded-xl border border-[#cddcd7] bg-[#fbfdfc] p-4 md:block">
      <div className="grid grid-cols-[repeat(4,minmax(0,1fr))_200px] gap-x-3">
        {top.map((category) => (
          <div key={category.value} className="flex flex-col">
            <FishboneCard category={category} causes={byCategory(category.value)} />
            <div aria-hidden="true" className="mx-auto min-h-5 w-0.5 flex-1 bg-[#8fb3aa]" />
          </div>
        ))}
        <div />
        <div aria-hidden="true" className="col-span-4 self-center rounded bg-[#0f3d36] py-0.5" />
        <div className="flex items-center">
          <div aria-hidden="true" className="h-0 w-0 border-y-[10px] border-l-[14px] border-y-transparent border-l-[#0f3d36]" />
          <div className="ml-1.5 flex-1 rounded-lg bg-[#0f3d36] p-3 text-xs leading-snug text-white">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#9fd0c5]">Problem</p>
            <p className="line-clamp-5">{problem?.trim() || 'Write the problem statement on the Overview tab.'}</p>
          </div>
        </div>
        {bottom.map((category) => (
          <div key={category.value} className="flex flex-col">
            <div aria-hidden="true" className="mx-auto min-h-5 w-0.5 flex-1 bg-[#8fb3aa]" />
            <FishboneCard category={category} causes={byCategory(category.value)} />
          </div>
        ))}
        <div className="flex flex-col justify-end gap-1 pl-2 text-xs text-[#4d6660]">
          <p className="flex items-center gap-1.5"><CauseDot priority /> <strong className="text-[#17322d]">Priority cause</strong></p>
          <p className="flex items-center gap-1.5"><CauseDot priority={false} /> Other cause</p>
        </div>
      </div>
    </figure>
  );
}

// The fishbone in a pop-up window, opened from a button on the tab.
// A native <dialog> keeps keyboard focus inside and closes with Escape.
function FishboneDialog({ open, onClose, causes, problem }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      aria-labelledby="fishbone-title"
      className="m-auto w-[min(1200px,95vw)] max-w-none rounded-2xl border border-[#cddcd7] bg-white p-0 shadow-2xl backdrop:bg-[#0f3d36]/50"
    >
      <div className="flex items-start justify-between gap-3 border-b border-[#e3ece9] px-5 py-4">
        <div>
          <h3 id="fishbone-title" className="text-lg font-semibold text-[#17322d]">Fishbone diagram</h3>
          <p className="text-sm text-[#4a6660]">The root causes by category, all pointing at the problem.</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close the fishbone diagram" className="rounded-lg p-2 text-[#2e4a44] hover:bg-[#f3f8f6]">
          <X aria-hidden="true" className="h-5 w-5" />
        </button>
      </div>
      <div className="max-h-[80vh] overflow-auto p-5">
        {open && <Fishbone causes={causes} problem={problem} />}
      </div>
    </dialog>
  );
}

function CauseForm({ initial, problem, busy, error, submitLabel, onSubmit, onCancel }) {
  const [form, setForm] = useState({
    category: initial?.category || 'processes',
    statement: initial?.statement || '',
    gap_note: initial?.gap_note || '',
    is_priority: Boolean(initial?.is_priority)
  });
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
  const hint = repeatsProblem(form.statement, problem);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({ ...form, statement: form.statement.trim(), gap_note: form.gap_note.trim() || null });
      }}
      aria-label={initial ? `Edit ${initial.code}` : 'Add a cause'}
      className="space-y-3"
    >
      <div className="grid gap-3 md:grid-cols-[240px_minmax(0,1fr)]">
        <label className={label}>
          Cause category
          <select value={form.category} onChange={set('category')} className={field}>
            {CAUSE_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
          <span className="mt-1 block text-xs font-normal text-[#4a6660]">
            {CAUSE_CATEGORIES.find((c) => c.value === form.category)?.hint}
          </span>
        </label>
        <label className={label}>
          Cause: why does the gap happen here?
          <input
            required
            minLength={3}
            maxLength={500}
            value={form.statement}
            onChange={set('statement')}
            className={field}
            placeholder="For example: No one calls clients who miss their sample collection"
          />
        </label>
      </div>
      {hint && (
        <p role="note" className="flex items-start gap-2 rounded-lg border border-[#f1d6a4] bg-[#fff8ec] p-3 text-sm text-[#8a4b08]">
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          This sounds like the problem itself. Does it explain <em>why</em> the gap exists? Ask &ldquo;why?&rdquo; once more.
        </p>
      )}
      <label className={label}>
        Note <span className="font-normal text-[#4a6660]">(optional: what you saw, for example &ldquo;mostly on Tuesday clinic&rdquo;)</span>
        <input maxLength={1000} value={form.gap_note} onChange={set('gap_note')} className={field} />
      </label>
      <label className="flex items-center gap-2 text-sm font-semibold text-[#2e4a44]">
        <input type="checkbox" checked={form.is_priority} onChange={set('is_priority')} className="h-4 w-4 accent-[#087f73]" />
        Priority: big effect, and our team can act on it
      </label>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy || form.statement.trim().length < 3} className={primaryButton}>
          {busy ? 'Saving…' : submitLabel}
        </button>
        {onCancel && <button type="button" onClick={onCancel} disabled={busy} className={secondaryButton}>Cancel</button>}
      </div>
    </form>
  );
}

function CauseRow({ api, cause, problem, activities, canEdit, pointedAt, onChanged }) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // The Priority box changes at once; the saved value takes over when the list reloads.
  const [wantPriority, setWantPriority] = useState(null);
  const isPriority = wantPriority !== null && wantPriority !== cause.is_priority ? wantPriority : cause.is_priority;

  async function save(body) {
    setBusy(true);
    setError('');
    try {
      await api(`/cqi/root-causes/${cause.id}`, { method: 'PUT', body: JSON.stringify(body) });
      setEditing(false);
      onChanged();
    } catch (err) {
      setError(err.message);
      setWantPriority(null);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError('');
    try {
      await api(`/cqi/root-causes/${cause.id}`, { method: 'DELETE' });
      onChanged();
    } catch (err) {
      setError(err.message);
      setBusy(false);
      setConfirming(false);
    }
  }

  const togglePriority = () => {
    setWantPriority(!isPriority);
    save({ category: cause.category, statement: cause.statement, gap_note: cause.gap_note, is_priority: !isPriority });
  };

  if (editing) {
    return (
      <li className="border-t border-[#eaf0ee] bg-[#fbfdfc] p-4">
        <CauseForm initial={cause} problem={problem} busy={busy} error={error} submitLabel="Save cause" onSubmit={save} onCancel={() => setEditing(false)} />
      </li>
    );
  }

  const status = !cause.is_priority
    ? { text: 'Not a priority', className: 'bg-[#eef1f0] text-[#3f4f4b]' }
    : activities.length
      ? { text: `Addressed by ${activities.length} ${activities.length === 1 ? 'activity' : 'activities'}`, className: 'bg-[#e6f4f0] text-[#064b3e]' }
      : { text: 'Needs an activity', className: 'bg-[#fff1d6] text-[#8a4b08]' };

  return (
    <li className={`border-t border-[#eaf0ee] p-4 ${pointedAt ? 'bg-[#fff8ec]' : ''}`}>
      <div className="flex flex-wrap items-start gap-3">
        <span className="w-10 shrink-0 pt-0.5 text-xs font-bold text-[#4d6660]">{cause.code}</span>
        <div className="min-w-0 flex-1 basis-80">
          <p className={`text-sm leading-6 ${cause.is_priority ? 'font-semibold text-[#17322d]' : 'text-[#2e4a44]'}`}>{cause.statement}</p>
          {cause.gap_note && <p className="text-xs text-[#4a6660]">{cause.gap_note}</p>}
          {pointedAt && (
            <p className="mt-1 text-xs font-semibold text-[#8a4b08]">The reviewer&rsquo;s return comment is about this cause.</p>
          )}
          {cause.repeats_problem && (
            <p role="note" className="mt-1.5 rounded-lg border border-[#f1d6a4] bg-[#fff8ec] px-3 py-1.5 text-xs text-[#8a4b08]">
              This repeats the problem in other words. Does it explain why the gap exists?
            </p>
          )}
          {cause.is_priority && activities.length > 0 && (
            <ul className="mt-1.5 space-y-0.5 text-xs text-[#4d6660]">
              {activities.map((a) => <li key={a.id}>&bull; {a.title}</li>)}
            </ul>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${status.className}`}>{status.text}</span>
          {canEdit ? (
            <label className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${isPriority ? 'border-[#087f73] bg-[#e6f4f0] text-[#064b3e]' : 'border-[#b4c9c3] bg-white text-[#2e4a44]'}`}>
              <input type="checkbox" checked={isPriority} disabled={busy} onChange={togglePriority} className="h-4 w-4 accent-[#087f73]" />
              Priority
            </label>
          ) : cause.is_priority && (
            <span className="rounded-full bg-[#0f3d36] px-2.5 py-1 text-xs font-semibold text-white">Priority</span>
          )}
          {canEdit && !confirming && (
            <>
              <button type="button" onClick={() => setEditing(true)} aria-label={`Edit ${cause.code}`} className={`${smallButton} text-[#087f73]`}>
                <Pencil aria-hidden="true" className="h-3.5 w-3.5" /> Edit
              </button>
              <button type="button" onClick={() => setConfirming(true)} aria-label={`Delete ${cause.code}`} className={`${smallButton} text-[#8f2b1c]`}>
                <Trash2 aria-hidden="true" className="h-3.5 w-3.5" /> Delete
              </button>
            </>
          )}
        </div>
      </div>
      {confirming && (
        <div role="alertdialog" aria-label={`Delete ${cause.code}?`} className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-[#fdf3f1] p-3 text-sm">
          <span className="text-[#8f2b1c]">
            Delete this cause?{activities.length ? ' Its activities stay, but they will no longer be linked to it.' : ''}
          </span>
          <button type="button" disabled={busy} onClick={remove} className="rounded-lg bg-[#a33a28] px-3 py-1.5 font-semibold text-white disabled:opacity-60">
            {busy ? 'Deleting…' : 'Yes, delete'}
          </button>
          <button type="button" disabled={busy} onClick={() => setConfirming(false)} className={secondaryButton}>Cancel</button>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </li>
  );
}

export default function RootCausesTab({
  api, plan, causes, loading, error, actions, canEdit, examplePath, pointedCauseId, onChanged
}) {
  const [guideOpen, setGuideOpen] = useState(() => (canEdit || plan.is_example ? guideStartsOpen() : false));
  const [adding, setAdding] = useState(false);
  const [fishboneOpen, setFishboneOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [addError, setAddError] = useState('');
  const [formKey, setFormKey] = useState(0);

  const activitiesFor = (cause) => actions.filter((a) => (a.root_cause_ids || []).map(String).includes(String(cause.id)));
  const priority = causes.filter((c) => c.is_priority);
  const missing = priority.filter((c) => !activitiesFor(c).length);

  async function add(body) {
    setBusy(true);
    setAddError('');
    try {
      await api(`/cqi/plans/${plan.id}/root-causes`, { method: 'POST', body: JSON.stringify(body) });
      setFormKey((k) => k + 1);
      onChanged();
    } catch (err) {
      setAddError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h3 className="text-lg font-semibold text-[#17322d]">Root causes</h3>
          <p className="text-sm text-[#4a6660]">
            {canEdit
              ? 'List why the gap happens under each category, then tick the causes your team will work on. Every priority cause needs at least one activity.'
              : 'Written by the facility team. Priority causes are the ones the team chose to work on.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setFishboneOpen(true)}
          className="hidden items-center gap-2 rounded-lg border border-[#b4c9c3] bg-white px-4 py-2 text-sm font-semibold text-[#2e4a44] hover:bg-[#f3f8f6] md:inline-flex"
        >
          <Network aria-hidden="true" className="h-4 w-4" /> View fishbone diagram
        </button>
        <button
          type="button"
          onClick={() => setGuideOpen((open) => !open)}
          aria-expanded={guideOpen}
          className="inline-flex items-center gap-2 rounded-lg border border-[#9fd0c5] bg-[#e6f4f0] px-4 py-2 text-sm font-semibold text-[#064b3e] hover:bg-[#d9efe9]"
        >
          <HelpCircle aria-hidden="true" className="h-4 w-4" /> {guideOpen ? 'Hide the guide' : 'What is a root cause?'}
        </button>
        </div>
      </div>

      {guideOpen && <Guide examplePath={plan.is_example ? null : examplePath} onHide={() => setGuideOpen(false)} />}

      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {loading && <p role="status" className="text-sm text-[#4a6660]">Loading root causes…</p>}

      {!loading && (
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            ['Causes listed', causes.length, null],
            ['Priority causes', priority.length, priority.length ? null : 'Tick the ones you will work on'],
            ['Priority causes with no activity', missing.length, missing.length ? 'Add activities on Action Plans' : null]
          ].map(([text, value, note]) => (
            <div key={text} className={`rounded-xl border bg-white p-4 ${note ? 'border-[#f1d6a4]' : 'border-[#cddcd7]'}`}>
              <p className="text-xs font-semibold uppercase tracking-wide text-[#4a6660]">{text}</p>
              <p className="mt-1 text-2xl font-bold text-[#17322d]">{value}</p>
              {note && <p className="text-xs font-semibold text-[#8a4b08]">{note}</p>}
            </div>
          ))}
        </div>
      )}

      <FishboneDialog open={fishboneOpen} onClose={() => setFishboneOpen(false)} causes={causes} problem={plan.description} />
      <p className="text-xs text-[#4a6660] md:hidden">On a phone the causes show as a list. Open the plan on a computer to see the fishbone diagram.</p>

      {canEdit && (
        adding ? (
          <section className="rounded-xl border-2 border-[#087f73] bg-white p-5">
            <h4 className="mb-3 font-semibold text-[#17322d]">Add a cause</h4>
            <CauseForm
              key={formKey}
              problem={plan.description}
              busy={busy}
              error={addError}
              submitLabel="Add cause"
              onSubmit={add}
              onCancel={() => { setAdding(false); setAddError(''); }}
            />
          </section>
        ) : (
          <button type="button" onClick={() => setAdding(true)} className={`${primaryButton} inline-flex items-center gap-1.5`}>
            <Plus aria-hidden="true" className="h-4 w-4" /> Add a cause
          </button>
        )
      )}

      <div className="space-y-4">
        {CAUSE_CATEGORIES.map((category) => {
          const list = causes.filter((c) => c.category === category.value);
          const pr = list.filter((c) => c.is_priority).length;
          return (
            <section key={category.value} aria-label={category.label} className="overflow-hidden rounded-xl border border-[#cddcd7] bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#f4f8f7] px-4 py-2.5">
                <h4 className="text-sm font-semibold text-[#17322d]">{category.label}</h4>
                <span className="text-xs text-[#4d6660]">
                  {list.length ? `${list.length} ${list.length === 1 ? 'cause' : 'causes'}${pr ? `, ${pr} priority` : ''}` : 'None'}
                </span>
              </div>
              {list.length ? (
                <ul>
                  {list.map((cause) => (
                    <CauseRow
                      key={cause.id}
                      api={api}
                      cause={cause}
                      problem={plan.description}
                      activities={activitiesFor(cause)}
                      canEdit={canEdit}
                      pointedAt={String(pointedCauseId) === String(cause.id)}
                      onChanged={onChanged}
                    />
                  ))}
                </ul>
              ) : (
                <p className="border-t border-[#eaf0ee] px-4 py-3 text-xs text-[#4a6660]">
                  No causes in this category. That is fine if the team found none.
                </p>
              )}
            </section>
          );
        })}
      </div>

    </div>
  );
}
