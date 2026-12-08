import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Check, HelpCircle, Network, Pencil, Plus, Trash2, X } from 'lucide-react';
import { CAUSE_CATEGORIES, repeatsProblem } from '../../lib/rootCauses.js';

const field = 'mt-1 w-full rounded-lg border border-[#b4c9c3] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/15';
const label = 'block text-sm font-semibold text-[#2e4a44]';
const primaryButton = 'rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066a60] disabled:cursor-not-allowed disabled:bg-[#b9cec9]';
const secondaryButton = 'rounded-lg border border-[#b4c9c3] bg-white px-4 py-2 text-sm font-semibold text-[#2e4a44] hover:bg-[#f3f8f6] disabled:opacity-60';
const iconButton = 'inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#4a6660] hover:bg-[#f3f8f6] disabled:opacity-60';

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

// A pop-up window over the page. A native <dialog> keeps keyboard focus
// inside, dims the page behind it and closes with Escape.
function Modal({ open, onClose, titleId, title, subtitle, className = '', children }) {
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
      aria-labelledby={titleId}
      className={`m-auto max-w-none rounded-2xl border border-[#cddcd7] bg-white p-0 shadow-2xl backdrop:bg-[#0f3d36]/50 ${className}`}
    >
      <div className="flex items-start justify-between gap-3 border-b border-[#e3ece9] px-5 py-4">
        <div>
          <h3 id={titleId} className="text-lg font-semibold text-[#17322d]">{title}</h3>
          {subtitle && <p className="text-sm text-[#4a6660]">{subtitle}</p>}
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-[#2e4a44] hover:bg-[#f3f8f6]">
          <X aria-hidden="true" className="h-5 w-5" />
        </button>
      </div>
      {open && children}
    </dialog>
  );
}

// The form inside the Add a cause and Edit pop-up.
function CauseForm({ initial, startCategory, problem, busy, error, submitLabel, onSubmit, onCancel }) {
  const [form, setForm] = useState({
    category: initial?.category || startCategory || 'processes',
    statement: initial?.statement || '',
    gap_note: initial?.gap_note || '',
    is_priority: Boolean(initial?.is_priority)
  });
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));
  const hint = repeatsProblem(form.statement, problem);
  const categoryHint = CAUSE_CATEGORIES.find((c) => c.value === form.category)?.hint;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({ ...form, statement: form.statement.trim(), gap_note: form.gap_note.trim() || null });
      }}
      aria-label={initial ? `Edit ${initial.code}` : 'Add a cause'}
    >
      <div className="max-h-[70vh] space-y-5 overflow-y-auto px-5 py-4">
        {problem?.trim() && (
          <p className="rounded-lg bg-[#f4f8f7] px-3 py-2.5 text-sm leading-6 text-[#2e4a44]">
            <strong>Problem:</strong> {problem.trim()}
          </p>
        )}

        <fieldset>
          <legend className={label}>Category</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {CAUSE_CATEGORIES.map((c) => {
              const on = form.category === c.value;
              return (
                <label
                  key={c.value}
                  className={`cursor-pointer rounded-full border-[1.5px] px-3.5 py-1.5 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#087f73]/40 ${on ? 'border-[#087f73] bg-[#087f73] font-semibold text-white' : 'border-[#cddcd7] bg-white text-[#2e4a44] hover:bg-[#f3f8f6]'}`}
                >
                  <input type="radio" name="category" value={c.value} checked={on} onChange={() => set('category', c.value)} className="sr-only" />
                  {c.label}
                </label>
              );
            })}
          </div>
          {categoryHint && <p className="mt-2 text-xs text-[#4a6660]">Think about: {categoryHint.toLowerCase()}</p>}
        </fieldset>

        <label className={label}>
          The cause: why does the gap happen?
          <textarea
            required
            minLength={3}
            maxLength={500}
            rows={3}
            value={form.statement}
            onChange={(e) => set('statement', e.target.value)}
            className={`${field} resize-y`}
            placeholder="For example: no list of clients with a high viral load is kept, so EAC sessions are not booked"
          />
          <span className="mt-1 block text-xs font-normal text-[#4a6660]">Tip: if your answer still sounds like the problem, ask &ldquo;why?&rdquo; once more.</span>
        </label>
        {hint && (
          <p role="note" className="flex items-start gap-2 rounded-lg border border-[#f1d6a4] bg-[#fff8ec] p-3 text-sm text-[#8a4b08]">
            <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            This sounds like the problem itself. Does it explain <em>why</em> the gap exists? Ask &ldquo;why?&rdquo; once more.
          </p>
        )}

        <label className={label}>
          Note <span className="font-normal text-[#4a6660]">(optional: what you saw, for example &ldquo;mostly on Tuesday clinic&rdquo;)</span>
          <input maxLength={1000} value={form.gap_note} onChange={(e) => set('gap_note', e.target.value)} className={field} />
        </label>

        <label className={`flex cursor-pointer items-start gap-3 rounded-xl border-[1.5px] p-3.5 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#087f73]/40 ${form.is_priority ? 'border-[#087f73] bg-[#e6f4f0]' : 'border-[#cddcd7] bg-white'}`}>
          <input type="checkbox" checked={form.is_priority} onChange={(e) => set('is_priority', e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#087f73]" />
          <span>
            <span className="block text-sm font-semibold text-[#17322d]">Make this a priority cause</span>
            <span className="block text-xs text-[#4a6660]">It has a big effect on the problem, and your team can act on it. Each priority cause needs an activity.</span>
          </span>
        </label>

        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      </div>
      <div className="flex justify-end gap-2 border-t border-[#e3ece9] px-5 py-4">
        <button type="button" onClick={onCancel} disabled={busy} className={secondaryButton}>Cancel</button>
        <button type="submit" disabled={busy || form.statement.trim().length < 3} className={primaryButton}>
          {busy ? 'Saving…' : submitLabel}
        </button>
      </div>
    </form>
  );
}

// One window for adding and editing. `open` is null (closed),
// { category } to add, or { cause } to edit.
function CauseDialog({ api, plan, open, onClose, onChanged }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const editing = open?.cause;

  const close = () => { setError(''); onClose(); };

  async function submit(body) {
    setBusy(true);
    setError('');
    try {
      if (editing) {
        await api(`/cqi/root-causes/${editing.id}`, { method: 'PUT', body: JSON.stringify(body) });
      } else {
        await api(`/cqi/plans/${plan.id}/root-causes`, { method: 'POST', body: JSON.stringify(body) });
      }
      onChanged();
      close();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={Boolean(open)}
      onClose={close}
      titleId="cause-dialog-title"
      title={editing ? `Edit ${editing.code}` : 'Add a cause'}
      subtitle="Why does the problem happen? One reason per cause."
      className="w-[min(680px,95vw)]"
    >
      <CauseForm
        key={editing ? `edit-${editing.id}` : `add-${open?.category || ''}`}
        initial={editing}
        startCategory={open?.category}
        problem={plan.description}
        busy={busy}
        error={error}
        submitLabel={editing ? 'Save changes' : 'Add cause'}
        onSubmit={submit}
        onCancel={close}
      />
    </Modal>
  );
}

function Pill({ className, children }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${className}`}>{children}</span>;
}

function CauseRow({ api, cause, activities, canEdit, pointedAt, onEdit, onChanged }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // The Priority button changes at once; the saved value takes over when the list reloads.
  const [wantPriority, setWantPriority] = useState(null);
  const isPriority = wantPriority !== null && wantPriority !== cause.is_priority ? wantPriority : cause.is_priority;

  async function togglePriority() {
    setWantPriority(!isPriority);
    setBusy(true);
    setError('');
    try {
      await api(`/cqi/root-causes/${cause.id}`, {
        method: 'PUT',
        body: JSON.stringify({ category: cause.category, statement: cause.statement, gap_note: cause.gap_note, is_priority: !isPriority })
      });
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

  const priorityClass = isPriority ? 'bg-[#0f3d36] text-white' : 'bg-[#eef1f0] text-[#3f4f4b]';

  return (
    <li className={`border-t border-[#eaf0ee] px-4 py-3.5 first:border-t-0 ${pointedAt ? 'bg-[#fff8ec]' : ''}`}>
      <div className="flex items-start gap-3">
        <span className="w-9 shrink-0 pt-0.5 text-xs font-bold text-[#4d6660]">{cause.code}</span>
        <div className="min-w-0 flex-1">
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
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {canEdit ? (
              <button
                type="button"
                onClick={togglePriority}
                disabled={busy}
                aria-pressed={isPriority}
                title={isPriority ? 'Click to mark as not a priority' : 'Click to make this a priority cause'}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold disabled:opacity-60 ${priorityClass}`}
              >
                {isPriority && <Check aria-hidden="true" className="h-3.5 w-3.5" />}
                <span className="text-xs">{isPriority ? 'Priority' : 'Not a priority'}</span>
              </button>
            ) : (
              <Pill className={priorityClass}>{isPriority ? 'Priority' : 'Not a priority'}</Pill>
            )}
            {cause.is_priority && activities.map((a) => (
              <Pill key={a.id} className="bg-[#e6f4f0] text-[#064b3e]">Fixed by: {a.title}</Pill>
            ))}
            {cause.is_priority && !activities.length && (
              <Pill className="bg-[#fff1d6] text-[#8a4b08]">Needs an activity on Action Plans</Pill>
            )}
          </div>
        </div>
        {canEdit && !confirming && (
          <div className="flex shrink-0">
            <button type="button" onClick={onEdit} aria-label={`Edit ${cause.code}`} title="Edit" className={iconButton}>
              <Pencil aria-hidden="true" className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => setConfirming(true)} aria-label={`Delete ${cause.code}`} title="Delete" className={`${iconButton} hover:text-[#8f2b1c]`}>
              <Trash2 aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
        )}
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

function ProblemCard({ problem }) {
  return (
    <div className="rounded-xl bg-[#0f3d36] px-5 py-4 text-white">
      <p className="text-[11px] font-bold uppercase tracking-wider text-[#9fd0c5]">The problem</p>
      <p className="mt-1 text-sm leading-6">{problem?.trim() || 'Write the problem statement on the Overview tab.'}</p>
    </div>
  );
}

function ChecklistItem({ done, children, note }) {
  return (
    <li className="flex items-start gap-2.5 text-sm text-[#17322d]">
      <span
        aria-hidden="true"
        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${done ? 'bg-[#087f73] text-white' : 'border-2 border-[#b4c9c3] bg-white'}`}
      >
        {done && <Check className="h-3 w-3" strokeWidth={3} />}
      </span>
      <span>
        <span className="sr-only">{done ? 'Done: ' : 'Not done yet: '}</span>
        {children}
        {note && <span className="block text-xs font-semibold text-[#8a4b08]">{note}</span>}
      </span>
    </li>
  );
}

export default function RootCausesTab({
  api, plan, causes, loading, error, actions, canEdit, examplePath, pointedCauseId, onChanged
}) {
  const [guideOpen, setGuideOpen] = useState(() => (canEdit || plan.is_example ? guideStartsOpen() : false));
  const [fishboneOpen, setFishboneOpen] = useState(false);
  // null = closed; { category } = add (category may be empty); { cause } = edit.
  const [causeDialog, setCauseDialog] = useState(null);

  const activitiesFor = (cause) => actions.filter((a) => (a.root_cause_ids || []).map(String).includes(String(cause.id)));
  const priority = causes.filter((c) => c.is_priority);
  const missing = priority.filter((c) => !activitiesFor(c).length);
  const used = CAUSE_CATEGORIES.filter((cat) => causes.some((c) => c.category === cat.value));
  const unused = CAUSE_CATEGORIES.filter((cat) => !causes.some((c) => c.category === cat.value));
  const addCause = (category = '') => setCauseDialog({ category });
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h3 className="text-lg font-semibold text-[#17322d]">Root causes</h3>
          <p className="text-sm text-[#4a6660]">
            {canEdit
              ? 'Why does the gap happen? List the causes under the right category, then mark the ones your team will work on.'
              : 'Written by the facility team. Priority causes are the ones the team chose to work on.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {causes.length > 0 && (
            <button
              type="button"
              onClick={() => setFishboneOpen(true)}
              className="hidden items-center gap-2 rounded-lg border border-[#b4c9c3] bg-white px-4 py-2 text-sm font-semibold text-[#2e4a44] hover:bg-[#f3f8f6] md:inline-flex"
            >
              <Network aria-hidden="true" className="h-4 w-4" /> View fishbone diagram
            </button>
          )}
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

      {!loading && causes.length === 0 && (
        <>
          <ProblemCard problem={plan.description} />
          {canEdit ? (
            <>
              <section className="flex flex-col items-center gap-4 rounded-xl border border-[#cddcd7] bg-white p-6 text-center">
                <h4 className="text-base font-semibold text-[#17322d]">No causes yet. Start by asking &ldquo;why?&rdquo;</h4>
                <p className="max-w-xl text-sm leading-6 text-[#4a6660]">
                  With your CQI team, ask why the problem above happens. Each answer is a cause. If an answer still sounds like the problem, ask &ldquo;why?&rdquo; again.
                </p>
                <ol className="flex flex-wrap justify-center gap-2 text-sm text-[#2e4a44]">
                  {['List the causes', 'Mark the ones you will work on', 'Give each one an activity'].map((step, i) => (
                    <li key={step} className="rounded-full bg-[#f4f8f7] px-3.5 py-1.5"><strong className="text-[#087f73]">{i + 1}</strong> {step}</li>
                  ))}
                </ol>
                <button type="button" onClick={() => addCause()} className={`${primaryButton} inline-flex items-center gap-1.5 px-5 py-2.5`}>
                  <Plus aria-hidden="true" className="h-4 w-4" /> Add the first cause
                </button>
              </section>
              <section aria-labelledby="rc-start-category">
                <h4 id="rc-start-category" className="mb-2 text-sm font-semibold text-[#2e4a44]">Or start from a category</h4>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {CAUSE_CATEGORIES.map((cat) => (
                    <button
                      key={cat.value}
                      type="button"
                      onClick={() => addCause(cat.value)}
                      className="flex flex-col items-start gap-1 rounded-xl border border-[#cddcd7] bg-white p-4 text-left hover:border-[#087f73] hover:bg-[#f7fbfa]"
                    >
                      <span className="text-sm font-semibold text-[#17322d]">{cat.label}</span>
                      <span className="text-xs leading-5 text-[#4a6660]">{cat.hint}</span>
                      <span className="mt-1 text-sm font-semibold text-[#087f73]">+ Add a cause here</span>
                    </button>
                  ))}
                </div>
              </section>
            </>
          ) : (
            <p className="rounded-xl border border-[#cddcd7] bg-white p-4 text-sm text-[#4a6660]">The facility team has not listed any causes yet.</p>
          )}
        </>
      )}

      {!loading && causes.length > 0 && (
        <>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <ProblemCard problem={plan.description} />
            <div className="rounded-xl border border-[#cddcd7] bg-white px-5 py-4">
              <p className="text-sm font-semibold text-[#2e4a44]">Ready for review when all three are done</p>
              <ul className="mt-2.5 space-y-2">
                <ChecklistItem done={causes.length > 0}><strong>{plural(causes.length, 'cause', 'causes')}</strong> listed</ChecklistItem>
                <ChecklistItem done={priority.length > 0} note={priority.length ? null : 'Mark the causes you will work on'}>
                  <strong>{plural(priority.length, 'priority cause', 'priority causes')}</strong> chosen
                </ChecklistItem>
                <ChecklistItem
                  done={priority.length > 0 && missing.length === 0}
                  note={missing.length ? `${plural(missing.length, 'priority cause still needs', 'priority causes still need')} an activity on Action Plans` : null}
                >
                  Every priority cause has <strong>an activity</strong>
                </ChecklistItem>
              </ul>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <h4 className="text-base font-semibold text-[#17322d]">Causes by category</h4>
            {canEdit && (
              <button type="button" onClick={() => addCause()} className={`${primaryButton} inline-flex items-center gap-1.5`}>
                <Plus aria-hidden="true" className="h-4 w-4" /> Add a cause
              </button>
            )}
          </div>

          <div className="grid items-start gap-4 lg:grid-cols-2">
            {used.map((category) => {
              const list = causes.filter((c) => c.category === category.value);
              return (
                <section key={category.value} aria-label={category.label} className="overflow-hidden rounded-xl border border-[#cddcd7] bg-white">
                  <div className="flex items-center justify-between gap-2 border-b border-[#e3ece9] bg-[#f4f8f7] px-4 py-2.5">
                    <div>
                      <h5 className="text-sm font-semibold text-[#17322d]">{category.label}</h5>
                      <p className="text-xs text-[#4a6660]">{category.hint}</p>
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => addCause(category.value)}
                        aria-label={`Add a cause to ${category.label}`}
                        className="shrink-0 rounded-lg border border-[#b4c9c3] bg-white px-3 py-1.5 text-xs font-semibold text-[#087f73] hover:bg-[#f3f8f6]"
                      >
                        <span className="text-xs">+ Add</span>
                      </button>
                    )}
                  </div>
                  <ul>
                    {list.map((cause) => (
                      <CauseRow
                        key={cause.id}
                        api={api}
                        cause={cause}
                        activities={activitiesFor(cause)}
                        canEdit={canEdit}
                        pointedAt={String(pointedCauseId) === String(cause.id)}
                        onEdit={() => setCauseDialog({ cause })}
                        onChanged={onChanged}
                      />
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>

          {unused.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-[#b4c9c3] bg-white px-4 py-3">
              <span className="mr-1 text-sm text-[#4a6660]">No causes yet in:</span>
              {unused.map((cat) => (canEdit ? (
                <button
                  key={cat.value}
                  type="button"
                  onClick={() => addCause(cat.value)}
                  className="rounded-full border border-[#cddcd7] bg-[#f6f9f8] px-3 py-1.5 text-sm text-[#2e4a44] hover:border-[#087f73] hover:text-[#087f73]"
                >
                  <span className="text-sm">+ {cat.label}</span>
                </button>
              ) : (
                <span key={cat.value} className="rounded-full bg-[#f6f9f8] px-3 py-1.5 text-sm text-[#2e4a44]">{cat.label}</span>
              )))}
              <span className="ml-1 text-xs text-[#4a6660]">That is fine if the team found none.</span>
            </div>
          )}

          <p className="text-xs text-[#4a6660] md:hidden">On a phone the fishbone diagram is hidden. Open the plan on a computer to see it.</p>
        </>
      )}

      <Modal
        open={fishboneOpen}
        onClose={() => setFishboneOpen(false)}
        titleId="fishbone-title"
        title="Fishbone diagram"
        subtitle="The root causes by category, all pointing at the problem."
        className="w-[min(1200px,95vw)]"
      >
        <div className="max-h-[80vh] overflow-auto p-5">
          <Fishbone causes={causes} problem={plan.description} />
        </div>
      </Modal>

      {canEdit && (
        <CauseDialog api={api} plan={plan} open={causeDialog} onClose={() => setCauseDialog(null)} onChanged={onChanged} />
      )}
    </div>
  );
}
