import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { formatDate, ui } from '../locations/shared.js';

const LEVEL_WORD = { national: 'National', state: 'State', lga: 'LGA' };

// Approval chains (mockup 3): the default chain and each state's own chain.
// Plans already under review keep the chain they were submitted with.
export default function ChainsTab({ api, onDone }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState(null); // { scope: 'default' | stateId, title, steps, under_review }

  useEffect(() => {
    let active = true;
    api('/approval-chains')
      .then((d) => { if (active) setData(d); })
      .catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [api, reload]);

  if (error && !data) return <p role="alert" className="m-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>;
  if (!data) return <p className="p-4 text-sm text-[#4d6660]">Loading…</p>;

  const finished = (text) => { setEditing(null); setReload((n) => n + 1); onDone(text); };
  const open = (scope, title, chain, underReview) => setEditing({
    scope, title, under_review: underReview,
    steps: (chain?.steps ?? []).map((s) => ({ role_code: s.role_code, level_code: s.level_code, name: s.name, due_days: s.due_days }))
  });

  if (editing) {
    return <ChainEditor api={api} data={data} editing={editing} onCancel={() => setEditing(null)} onSaved={finished} />;
  }

  const def = data.default_chain;
  const own = data.states.filter((s) => s.chain);
  const usingDefault = data.states.filter((s) => !s.chain);

  return (
    <div className="space-y-5 p-4">
      <p className="max-w-3xl text-sm text-[#4d6660]">
        A chain is the order in which a plan is reviewed after the Focal Person submits it: up to {data.max_steps} steps,
        each one a role at a level. The reviewers at a step are the people with that role whose area covers the plan’s facility.
        If nobody holds a step for a plan, the Super Administrator can decide it. A returned plan starts again at step 1.
      </p>

      <section className="rounded-xl border border-[#cddcd7] p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-semibold text-[#17322d]">Default chain</h3>
            <p className="text-sm text-[#4d6660]">
              Used by {usingDefault.length} of {data.states.length} states{usingDefault.length ? `: ${usingDefault.map((s) => s.name).join(', ')}` : ''}.
            </p>
          </div>
          <button type="button" className={ui.outline} onClick={() => open('default', 'Default chain', def, data.states.filter((s) => !s.chain).reduce((n, s) => n + s.under_review, 0))}>
            Edit default chain
          </button>
        </div>
        <ChainSteps chain={def} />
      </section>

      <section className="rounded-xl border border-[#cddcd7] p-4">
        <h3 className="font-semibold text-[#17322d]">States</h3>
        <p className="text-sm text-[#4d6660]">Give a state its own chain when it reviews plans differently.</p>
        <ul className="mt-3 divide-y divide-[#e3ece9]">
          {data.states.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-semibold text-[#17322d]">
                  {s.name}
                  {!s.is_active && <span className="ml-2 rounded-full bg-[#eef1f0] px-2 py-0.5 text-xs font-semibold text-[#3f4f4b]">Switched off</span>}
                </p>
                <p className="text-sm text-[#4d6660]">
                  {s.chain ? `Own chain: ${s.chain.steps.map((st) => st.name).join(' → ')}` : 'Uses the default chain'}
                  {s.under_review ? ` · ${s.under_review} plan${s.under_review === 1 ? '' : 's'} under review` : ''}
                </p>
                {s.chain?.updated_by_name && (
                  <p className="text-xs text-[#6b8580]">Saved by {s.chain.updated_by_name} on {formatDate(s.chain.updated_at)}</p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={ui.secondary}
                  onClick={() => open(s.id, `${s.name} chain`, s.chain ?? def, s.under_review)}>
                  {s.chain ? 'Edit chain' : 'Give its own chain'}
                </button>
                {s.chain && <UseDefault api={api} state={s} onDone={finished} />}
              </div>
            </li>
          ))}
        </ul>
        {own.length === 0 && <p className="mt-2 text-sm text-[#4d6660]">Every state uses the default chain.</p>}
      </section>
    </div>
  );
}

function ChainSteps({ chain }) {
  if (!chain?.steps?.length) return <p className="mt-3 text-sm text-[#8a4b08]">No chain is set. Plans cannot be submitted until there is one.</p>;
  return (
    <ol className="mt-3 flex flex-col gap-2 lg:flex-row lg:flex-wrap" aria-label="Chain steps">
      <li className="rounded-lg border border-[#cddcd7] bg-[#f8fbfa] px-3 py-2 text-xs font-semibold text-[#4a6660]">Submitted by Focal Person</li>
      {chain.steps.map((s) => (
        <li key={s.step_order} className="rounded-lg border border-[#9fd0c5] bg-[#e6f4f0] px-3 py-2 text-xs text-[#064b3e]">
          <span className="font-semibold">{s.step_order}. {s.name}</span>
          <span className="block">{s.role_name}, {s.level_name ?? LEVEL_WORD[s.level_code]} · {s.due_days} days</span>
        </li>
      ))}
      <li className="rounded-lg border border-[#cddcd7] bg-[#f8fbfa] px-3 py-2 text-xs font-semibold text-[#4a6660]">Approved: implementation</li>
    </ol>
  );
}

function UseDefault({ api, state, onDone }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!confirm) return <button type="button" className={ui.secondary} onClick={() => setConfirm(true)}>Use the default</button>;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-[#4d6660]">Send {state.name} back to the default chain?</span>
      <button type="button" className={ui.danger} disabled={busy} onClick={async () => {
        setBusy(true); setError('');
        try { onDone((await api(`/approval-chains/${state.id}`, { method: 'DELETE' })).message); }
        catch (e) { setError(e.message); setBusy(false); }
      }}>Yes, use the default</button>
      <button type="button" className={ui.secondary} onClick={() => setConfirm(false)}>Cancel</button>
      {error && <span role="alert" className="text-red-700">{error}</span>}
    </div>
  );
}

function ChainEditor({ api, data, editing, onCancel, onSaved }) {
  const [steps, setSteps] = useState(editing.steps.length ? editing.steps : [{ role_code: '', level_code: '', name: '', due_days: 5 }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const roleOf = (code) => data.roles.find((r) => r.code === code);
  const levelName = (code) => data.levels.find((l) => l.code === code)?.name ?? LEVEL_WORD[code] ?? code;

  const change = (i, patch) => setSteps((all) => all.map((s, j) => {
    if (j !== i) return s;
    const next = { ...s, ...patch };
    // A new role keeps the level only if the role is given there.
    if (patch.role_code !== undefined) {
      const levels = roleOf(patch.role_code)?.levels ?? [];
      if (!levels.includes(next.level_code)) next.level_code = levels.length === 1 ? levels[0] : '';
    }
    return next;
  }));
  const move = (i, by) => setSteps((all) => {
    const next = [...all];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    return next;
  });

  async function save() {
    setBusy(true); setError('');
    try {
      const body = { steps: steps.map((s) => ({ ...s, due_days: Number(s.due_days) })) };
      onSaved((await api(`/approval-chains/${editing.scope}`, { method: 'PUT', body })).message);
    } catch (e) {
      setError(e.data?.problems?.join(' ') || e.message);
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4 p-4">
      <div>
        <h3 className="text-lg font-semibold text-[#17322d]">{editing.title}</h3>
        <p className="text-sm text-[#4d6660]">
          Steps run from top to bottom. Each role can be used once.
          {editing.under_review ? ` ${editing.under_review} plan${editing.under_review === 1 ? ' is' : 's are'} under review now and will keep the chain they started with.` : ''}
        </p>
      </div>
      <ol className="space-y-3">
        {steps.map((s, i) => {
          const role = roleOf(s.role_code);
          return (
            <li key={i} className="rounded-xl border border-[#cddcd7] p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-[#17322d]">Step {i + 1}</p>
                <div className="flex gap-1">
                  <IconButton label={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={16} /></IconButton>
                  <IconButton label={`Move step ${i + 1} down`} disabled={i === steps.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} /></IconButton>
                  <IconButton label={`Remove step ${i + 1}`} disabled={steps.length === 1} onClick={() => setSteps((all) => all.filter((_, j) => j !== i))}><Trash2 size={16} /></IconButton>
                </div>
              </div>
              <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className={ui.label}>Step name
                  <input className={ui.field} value={s.name} maxLength={80} onChange={(e) => change(i, { name: e.target.value })} placeholder="e.g. LGA review" />
                </label>
                <label className={ui.label}>Role
                  <select className={ui.field} value={s.role_code} onChange={(e) => change(i, { role_code: e.target.value })}>
                    <option value="">Choose a role</option>
                    {data.roles.map((r) => (
                      <option key={r.code} value={r.code} disabled={r.code !== s.role_code && steps.some((x) => x.role_code === r.code)}>{r.name}</option>
                    ))}
                  </select>
                </label>
                <label className={ui.label}>Level
                  <select className={ui.field} value={s.level_code} disabled={!role} onChange={(e) => change(i, { level_code: e.target.value })}>
                    <option value="">Choose a level</option>
                    {(role?.levels ?? []).map((l) => <option key={l} value={l}>{levelName(l)}</option>)}
                  </select>
                </label>
                <label className={ui.label}>Days to decide
                  <input className={ui.field} type="number" min={1} max={30} value={s.due_days} onChange={(e) => change(i, { due_days: e.target.value })} />
                </label>
              </div>
            </li>
          );
        })}
      </ol>
      {steps.length < data.max_steps && (
        <button type="button" className={ui.secondary} onClick={() => setSteps((all) => [...all, { role_code: '', level_code: '', name: '', due_days: 5 }])}>
          <Plus size={16} /> Add a step
        </button>
      )}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2 border-t border-[#e3ece9] pt-4">
        <button type="button" className={ui.primary} disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save chain'}</button>
        <button type="button" className={ui.secondary} disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function IconButton({ label, children, ...rest }) {
  return (
    <button type="button" aria-label={label} title={label}
      className="rounded-md border border-[#cddcd7] p-1.5 text-[#2e4a44] hover:bg-[#f3f7f6] disabled:opacity-40" {...rest}>
      {children}
    </button>
  );
}
