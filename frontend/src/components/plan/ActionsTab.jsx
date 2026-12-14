import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, FlaskConical, Pencil, Plus, Trash2 } from 'lucide-react';
import { CATEGORY_LABEL, FREQUENCIES, FREQUENCY_LABEL } from '../../lib/rootCauses.js';
import { cyclesByAction } from '../../lib/pdsa.js';
import PdsaLog from './PdsaLog.jsx';
import PopUp, { CloseButton } from '../layout/PopUp.jsx';

const STATUSES = [
  ['pending', 'Not started'],
  ['in_progress', 'In progress'],
  ['completed', 'Completed'],
  ['blocked', 'Blocked'],
  ['cancelled', 'Cancelled']
];
const STATUS_LABEL = Object.fromEntries(STATUSES);
const STATUS_STYLE = {
  pending: 'bg-[#edf2f0] text-[#4d6660]',
  in_progress: 'bg-[#e3edfb] text-[#1d4f91]',
  completed: 'bg-[#d9efe9] text-[#064b3e]',
  blocked: 'bg-[#fde8e4] text-[#8f2b1c]',
  cancelled: 'bg-[#edf2f0] text-[#5f7a74] line-through'
};

const field = 'mt-1 w-full rounded-lg border border-[#b4c9c3] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/15';
const label = 'block text-sm font-semibold text-[#2e4a44]';
const primaryButton = 'rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066a60] disabled:cursor-not-allowed disabled:bg-[#b9cec9]';
const secondaryButton = 'rounded-lg border border-[#b4c9c3] bg-white px-4 py-2 text-sm font-semibold text-[#2e4a44] hover:bg-[#f3f8f6] disabled:opacity-60';
const smallButton = 'inline-flex items-center gap-1.5 rounded-lg border border-[#cddcd7] px-3 py-1.5 text-sm font-semibold hover:bg-[#f3f8f6]';

const formatDate = (value) =>
  value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null;

function CausePicker({ causes, picked, onToggle, causesPath }) {
  const priority = causes.filter((c) => c.is_priority);
  const others = causes.filter((c) => !c.is_priority);
  const box = (c) => {
    const on = picked.includes(String(c.id));
    return (
      <label
        key={c.id}
        className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 text-sm leading-snug ${on ? 'border-[#087f73] bg-[#e6f4f0]' : 'border-[#cddcd7] bg-white hover:border-[#9fd0c5]'}`}
      >
        <input type="checkbox" checked={on} onChange={() => onToggle(String(c.id))} className="mt-0.5 h-4 w-4 shrink-0 accent-[#087f73]" />
        <span>
          <strong className="text-[#4d6660]">{c.code}</strong> <span className="text-[#17322d]">{c.statement}</span>{' '}
          <span className="text-xs text-[#4a6660]">({CATEGORY_LABEL[c.category]})</span>
        </span>
      </label>
    );
  };

  return (
    <fieldset>
      <legend className={label}>
        Which root causes does it fix? <span className="font-normal text-[#4a6660]">Tick one or more.</span>
      </legend>
      {!causes.length ? (
        <p className="mt-1 rounded-lg border border-dashed border-[#f1d6a4] bg-[#fffaf1] p-3 text-sm text-[#8a4b08]">
          No root causes yet. <Link to={causesPath} className="font-semibold underline">List them on the Root Causes tab</Link> first, then link this activity.
        </p>
      ) : (
        <div className="mt-1 space-y-1.5">
          {priority.map(box)}
          {!priority.length && (
            <p className="text-xs text-[#8a4b08]">No cause is marked priority yet. Tick Priority on the Root Causes tab.</p>
          )}
          {others.length > 0 && (
            <details className="pt-1" open={others.some((c) => picked.includes(String(c.id)))}>
              <summary className="cursor-pointer text-xs font-semibold text-[#087f73]">Other causes ({others.length})</summary>
              <div className="mt-1.5 space-y-1.5">{others.map(box)}</div>
            </details>
          )}
        </div>
      )}
    </fieldset>
  );
}

function Editor({ api, plan, item, objectives, causes, causesPath, defaultObjectiveId, suggestedCauseIds = [], assignees, assigneesError, onCancel, onSaved }) {
  // A new activity starts with the only objective chosen, the priority causes
  // that have no activity yet ticked, and "Once". The status starts as Not started.
  const firstObjective = defaultObjectiveId || (objectives.length === 1 ? objectives[0].id : '');
  const [form, setForm] = useState({
    title: item?.title || '',
    objective_id: item ? item.objective_id || '' : firstObjective,
    description: item?.description || '',
    assigned_to: item?.assigned_to || '',
    due_date: item?.due_date ? String(item.due_date).slice(0, 10) : '',
    status: item?.status || 'pending',
    expected_output: item?.expected_output || '',
    frequency: item ? item.frequency || '' : 'once',
    root_cause_ids: item ? (item.root_cause_ids || []).map(String) : suggestedCauseIds.map(String)
  });
  const [showDetails, setShowDetails] = useState(Boolean(item?.description));
  const toggleCause = (id) => setForm((prev) => ({
    ...prev,
    root_cause_ids: prev.root_cause_ids.includes(id) ? prev.root_cause_ids.filter((x) => x !== id) : [...prev.root_cause_ids, id]
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(item ? `/cqi/actions/${item.id}` : `/cqi/plans/${plan.id}/actions`, {
        method: item ? 'PUT' : 'POST',
        body: JSON.stringify({
          title: form.title.trim(),
          description: form.description.trim() || null,
          objective_id: form.objective_id || null,
          assigned_to: form.assigned_to || null,
          due_date: form.due_date || null,
          status: form.status,
          expected_output: form.expected_output.trim() || null,
          frequency: form.frequency || null,
          root_cause_ids: form.root_cause_ids
        })
      });
      onSaved(item ? 'Activity updated.' : 'Activity added.');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <PopUp onClose={onCancel} labelledBy="activity-editor-title" className="w-[min(860px,96vw)]">
    <form onSubmit={save} aria-label={item ? 'Edit activity' : 'New activity'}>
      <div className="flex items-start justify-between gap-3 border-b border-[#e0e9e6] px-5 py-4">
        <h4 id="activity-editor-title" className="text-lg font-semibold text-[#17322d]">{item ? `Edit ${item.reference_no}` : 'New activity'}</h4>
        <CloseButton onClick={onCancel} />
      </div>
      <div className="space-y-4 px-5 py-4">
        <label className={label}>
          Activity
          <input required minLength={3} maxLength={250} value={form.title} onChange={set('title')} className={field}
            placeholder="e.g. Phone reminders two days before each refill appointment" />
        </label>
        <label className={label}>
          SMART objective it serves
          <select value={form.objective_id} onChange={set('objective_id')} className={field}>
            <option value="">Not linked to an objective</option>
            {objectives.map((o, i) => (
              <option key={o.id} value={o.id}>Objective {i + 1}: {o.statement.length > 90 ? `${o.statement.slice(0, 90)}…` : o.statement}</option>
            ))}
          </select>
        </label>
        <CausePicker causes={causes} picked={form.root_cause_ids} onToggle={toggleCause} causesPath={causesPath} />
        <label className={label}>
          Expected output
          <span className="block text-xs font-normal text-[#4a6660]">What will show it is done, for example &ldquo;Validated contact line list&rdquo;.</span>
          <input maxLength={500} value={form.expected_output} onChange={set('expected_output')} className={field} />
        </label>
        {showDetails ? (
          <label className={label}>
            Details <span className="font-normal text-[#4a6660]">(optional)</span>
            <textarea rows={2} value={form.description} onChange={set('description')} className={field} />
          </label>
        ) : (
          <button type="button" onClick={() => setShowDetails(true)} className="text-sm font-semibold text-[#087f73] hover:underline">
            + Add details
          </button>
        )}
        <div className={`grid gap-4 sm:grid-cols-2 ${item ? 'lg:grid-cols-4' : 'lg:grid-cols-3'}`}>
          <label className={label}>
            Responsible person
            <select value={form.assigned_to} onChange={set('assigned_to')} className={field}>
              <option value="">Not assigned yet</option>
              {assignees.map((user) => <option key={user.id} value={user.id}>{user.full_name}</option>)}
            </select>
            {assigneesError && <span className="mt-1 block text-xs font-normal text-red-700">{assigneesError}</span>}
            {!assigneesError && !assignees.length && (
              <span className="mt-1 block text-xs font-normal text-[#4a6660]">No one is assigned to this facility yet.</span>
            )}
            {item?.suggested_owner && (
              <span className="mt-1 block text-xs font-normal text-[#8a4b08]">The template suggests: {item.suggested_owner}</span>
            )}
          </label>
          <label className={label}>
            How often
            <select value={form.frequency} onChange={set('frequency')} className={field}>
              <option value="">Choose</option>
              {FREQUENCIES.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
            </select>
          </label>
          <label className={label}>
            Due date
            <input type="date" value={form.due_date} onChange={set('due_date')} className={field} />
          </label>
          {item && (
            <label className={label}>
              Status
              <select value={form.status} onChange={set('status')} className={field}>
                {STATUSES.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
              </select>
            </label>
          )}
        </div>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <div className="flex gap-2">
          <button type="submit" disabled={busy || form.title.trim().length < 3} className={primaryButton}>
            {busy ? 'Saving…' : item ? 'Save changes' : 'Add activity'}
          </button>
          <button type="button" onClick={onCancel} disabled={busy} className={secondaryButton}>Cancel</button>
        </div>
      </div>
    </form>
    </PopUp>
  );
}

function ActivityCard({ api, item, causes, example, canEdit, showProgress, onEdit, onDeleted, pdsa }) {
  const linked = causes.filter((c) => (item.root_cause_ids || []).map(String).includes(String(c.id)));
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pdsaOpen, setPdsaOpen] = useState(false);
  const closed = ['completed', 'cancelled'].includes(item.status);
  const pdsaButton = pdsa && (pdsa.cycles.length > 0 || (pdsa.canWrite && !closed));

  async function remove() {
    setBusy(true);
    setError('');
    try {
      await api(`/cqi/actions/${item.id}`, { method: 'DELETE' });
      onDeleted(`Deleted ${item.reference_no}.`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <article className="rounded-xl border border-[#cddcd7] bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-xs text-[#4a6660]">
            <span className="font-mono">{item.reference_no}</span>
            <span className={`rounded-full px-2 py-0.5 font-semibold ${STATUS_STYLE[item.status] || ''}`}>{STATUS_LABEL[item.status] || item.status}</span>
            {pdsa?.testing && <span className="rounded-full bg-[#e8f0fb] px-2 py-0.5 font-semibold text-[#1d4f91]">Testing this change</span>}
          </p>
          <p className="mt-1 font-semibold text-[#17322d]">{item.title}</p>
          {item.description && <p className="mt-0.5 whitespace-pre-wrap text-sm text-[#4d6660]">{item.description}</p>}
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-[#4d6660]">Fixes:</span>
            {linked.length ? linked.map((c) => (
              <span key={c.id} className="rounded-md border border-[#b9ddd4] bg-[#e6f4f0] px-2 py-0.5 text-xs text-[#064b3e]">
                <strong>{c.code}</strong> {c.statement}
              </span>
            )) : (
              <span className="text-xs font-semibold text-[#8a4b08]">No root cause linked yet</span>
            )}
          </div>
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {item.expected_output
              ? <span className="text-[#2e4a44]"><span className="text-[#4a6660]">Expected output</span> {item.expected_output}</span>
              : <span className="font-semibold text-[#8a4b08]">No expected output yet</span>}
            {item.frequency && <span className="text-[#2e4a44]"><span className="text-[#4a6660]">How often</span> {FREQUENCY_LABEL[item.frequency]}</span>}
          </p>
          <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {item.assigned_to
              ? <span className="text-[#2e4a44]"><span className="text-[#4a6660]">Responsible</span> {item.assigned_to_name || 'Assigned'}</span>
              : !example && <span className="font-semibold text-[#8a4b08]">No responsible person yet{item.suggested_owner ? ` (suggested: ${item.suggested_owner})` : ''}</span>}
            {item.due_date
              ? <span className="text-[#2e4a44]"><span className="text-[#4a6660]">Due</span> {formatDate(item.due_date)}</span>
              : <span className="font-semibold text-[#8a4b08]">No due date yet</span>}
            {showProgress && (
              <span className="text-[#2e4a44]">
                <span className="text-[#4a6660]">Progress</span> {item.validated_progress_percent == null ? 'none yet' : `${item.validated_progress_percent}%`}
              </span>
            )}
          </p>
        </div>
        {canEdit && !confirming && (
          <div className="flex gap-2">
            <button type="button" onClick={onEdit} aria-label={`Edit ${item.title}`} className={`${smallButton} text-[#087f73]`}>
              <Pencil aria-hidden="true" className="h-3.5 w-3.5" /> Edit
            </button>
            <button type="button" onClick={() => setConfirming(true)} aria-label={`Delete ${item.title}`} className={`${smallButton} text-[#8f2b1c]`}>
              <Trash2 aria-hidden="true" className="h-3.5 w-3.5" /> Delete
            </button>
          </div>
        )}
      </div>
      {confirming && (
        <div role="alertdialog" aria-label={`Delete ${item.title}?`} className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-[#fdf3f1] p-3 text-sm">
          <span className="text-[#8f2b1c]">Delete this activity? This cannot be undone.</span>
          <button type="button" disabled={busy} onClick={remove} className="rounded-lg bg-[#a33a28] px-3 py-1.5 font-semibold text-white disabled:opacity-60">
            {busy ? 'Deleting…' : 'Yes, delete'}
          </button>
          <button type="button" disabled={busy} onClick={() => setConfirming(false)} className={secondaryButton}>Cancel</button>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      {pdsaButton && (
        <div className="mt-3 border-t border-[#e0e9e6] pt-3">
          <button type="button" onClick={() => setPdsaOpen(true)} aria-label={`PDSA for ${item.title}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#9fd0c5] bg-[#e6f4f0] px-3 py-1.5 text-sm font-semibold text-[#064b3e] hover:bg-[#d9efe9]">
            <FlaskConical aria-hidden="true" className="h-4 w-4" />
            {pdsa.cycles.length ? `PDSA log · ${pdsa.cycles.length} ${pdsa.cycles.length === 1 ? 'cycle' : 'cycles'}` : 'Test with PDSA'}
          </button>
        </div>
      )}
      {pdsaOpen && (
        <PopUp onClose={() => setPdsaOpen(false)} labelledBy={`pdsa-title-${item.id}`} className="w-[min(900px,96vw)]">
          <div className="flex items-start justify-between gap-3 border-b border-[#e0e9e6] px-5 py-4">
            <div className="min-w-0">
              <h4 id={`pdsa-title-${item.id}`} className="text-lg font-semibold text-[#17322d]">Test with PDSA</h4>
              <p className="text-sm text-[#4a6660]">{item.reference_no} · {item.title}</p>
            </div>
            <CloseButton onClick={() => setPdsaOpen(false)} />
          </div>
          <div className="px-5 pb-5">
            <p className="mt-3 text-sm text-[#4d6660]">
              Plan what you will try, Do it on a few clients, Study the numbers, then Act: keep it, change it or drop it.
              PDSA is optional and does not change the activity's progress by itself.
            </p>
            <PdsaLog api={api} item={item} cycles={pdsa.cycles} canWrite={pdsa.canWrite} isFocal={pdsa.isFocal} onChanged={pdsa.onChanged} />
          </div>
        </PopUp>
      )}
    </article>
  );
}

export default function ActionsTab({
  api, plan, actions, loading, error, objectives, causes = [], assignees, assigneesError, canEdit, objectivesPath, causesPath, onChanged,
  pdsa = null
}) {
  // pdsa = { cycles, writable, error, isFocal, onChanged } once the plan is approved.
  const cycleMap = cyclesByAction(pdsa?.cycles || []);
  const pdsaFor = (item) => {
    if (!pdsa) return null;
    const list = cycleMap.get(String(item.id)) || [];
    const last = list[list.length - 1];
    return {
      cycles: list,
      testing: Boolean(last && last.status !== 'completed'),
      canWrite: pdsa.writable.includes(String(item.id)),
      isFocal: pdsa.isFocal,
      onChanged: pdsa.onChanged
    };
  };
  const covered = new Set(actions.flatMap((a) => (a.root_cause_ids || []).map(String)));
  const unaddressed = causes.filter((c) => c.is_priority && !covered.has(String(c.id)));
  // null = closed; { id } = editing that activity; { objectiveId } = adding under that objective ('' = unlinked).
  const [editing, setEditing] = useState(null);
  const [message, setMessage] = useState('');
  const showProgress = plan.approval_status === 'approved';

  const done = (text) => {
    setEditing(null);
    setMessage(text);
    onChanged();
  };
  const open = (target) => {
    setMessage('');
    setEditing(target);
  };

  const groups = [
    ...objectives.map((o, i) => ({
      key: String(o.id),
      title: `Objective ${i + 1}`,
      statement: o.statement,
      objectiveId: o.id,
      items: actions.filter((a) => String(a.objective_id) === String(o.id))
    })),
    {
      key: 'unlinked',
      title: 'Not linked to an objective',
      statement: null,
      objectiveId: '',
      items: actions.filter((a) => !a.objective_id || !objectives.some((o) => String(o.id) === String(a.objective_id)))
    }
  ].filter((g) => g.key !== 'unlinked' || g.items.length);

  const editorProps = { api, plan, objectives, causes, causesPath, assignees, assigneesError, onCancel: () => setEditing(null), onSaved: done };
  const editingItem = editing?.id ? actions.find((a) => a.id === editing.id) : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-[#17322d]">Action Plans</h3>
          <p className="text-sm text-[#4a6660]">
            Each activity is a change idea: it serves one SMART objective and fixes one or more root causes. Every activity needs a
            responsible person, a due date and an expected output before the plan is submitted.
          </p>
        </div>
        {canEdit && editing === null && (
          <button type="button" onClick={() => open({ objectiveId: objectives.length === 1 ? objectives[0].id : '' })} className={`${primaryButton} inline-flex items-center gap-1.5`}>
            <Plus aria-hidden="true" className="h-4 w-4" /> Add activity
          </button>
        )}
      </div>

      {message && <p role="status" className="rounded-lg bg-[#e6f4f0] p-3 text-sm text-[#064b3e]">{message}</p>}
      {unaddressed.length > 0 && (
        <div role="note" className="flex items-start gap-2 rounded-xl border border-[#f1d6a4] bg-[#fff8ec] p-4 text-sm text-[#6b3a06]">
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">
              {unaddressed.length === 1 ? '1 priority cause has no activity yet:' : `${unaddressed.length} priority causes have no activity yet:`}
            </p>
            <ul className="mt-1 space-y-0.5">
              {unaddressed.map((c) => <li key={c.id}><strong>{c.code}</strong> {c.statement}</li>)}
            </ul>
          </div>
        </div>
      )}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {pdsa?.error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{pdsa.error}</p>}
      {loading && <p role="status" className="text-sm text-[#4a6660]">Loading activities…</p>}

      {!objectives.length && (
        <p role="note" className="rounded-xl border border-[#c8daf3] bg-[#f2f7fd] p-4 text-sm text-[#1d4f91]">
          Activities are linked to SMART objectives. <Link to={objectivesPath} className="font-semibold underline">Add an objective first</Link>.
        </p>
      )}

      {editing && !editing.id && (
        <Editor {...editorProps} defaultObjectiveId={editing.objectiveId} suggestedCauseIds={unaddressed.map((c) => c.id)} />
      )}
      {editingItem && <Editor key={editingItem.id} {...editorProps} item={editingItem} />}

      {groups.map((group) => {
        return (
          <section key={group.key} aria-label={group.title} className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#e0e9e6] pb-2">
              <div className="min-w-0">
                <p className={`text-xs font-semibold uppercase tracking-wide ${group.key === 'unlinked' ? 'text-[#8a4b08]' : 'text-[#4a6660]'}`}>
                  {group.title} · {group.items.length} {group.items.length === 1 ? 'activity' : 'activities'}
                </p>
                {group.statement && <p className="mt-0.5 text-sm font-semibold text-[#17322d]">{group.statement}</p>}
                {group.key === 'unlinked' && (
                  <p className="mt-0.5 text-xs text-[#8a4b08]">Link these to an objective so reviewers can see what each one is for.</p>
                )}
              </div>
              {canEdit && editing === null && group.key !== 'unlinked' && (
                <button type="button" onClick={() => open({ objectiveId: group.objectiveId })} className={`${smallButton} text-[#087f73]`}>
                  <Plus aria-hidden="true" className="h-3.5 w-3.5" /> Add activity here
                </button>
              )}
            </div>
            {!group.items.length && (
              <p className="rounded-lg border border-dashed border-[#f1d6a4] bg-[#fffaf1] p-3 text-sm text-[#8a4b08]">
                No activities for this objective yet. The plan cannot be submitted until each objective has at least one.
              </p>
            )}
            {group.items.map((item) => (
              <ActivityCard
                key={item.id}
                api={api}
                item={item}
                causes={causes}
                example={Boolean(plan.is_example)}
                canEdit={canEdit && editing === null}
                showProgress={showProgress}
                onEdit={() => open({ id: item.id })}
                onDeleted={done}
                pdsa={pdsaFor(item)}
              />
            ))}
          </section>
        );
      })}
    </div>
  );
}
