import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { applyRoleCatalog } from '../../lib/roles.js';
import { formatDate, ui } from '../locations/shared.js';

const LEVEL_WORD = { national: 'National', state: 'State', lga: 'LGA', facility: 'Facility' };
const levelsText = (levels) => (levels ?? []).map((l) => LEVEL_WORD[l] ?? l).join(', ');

const ACCESS = [
  ['area', 'All plans in their area', 'Plans, reports and dashboards for their area, read only.'],
  ['at_step', 'Only plans that reach their step', 'Good for a final approver who should not see drafts.'],
  ['none', 'No plans', 'Not allowed while the role is a step in an approval chain.']
];
const ACCESS_SHORT = { area: 'All in their area', at_step: 'Only plans at their step', none: 'No plans' };

// What a role reviews, from the approval chains: "Step 3. GON approval in Akwa Ibom, Cross River".
function reviewsText(steps) {
  if (!steps?.length) return 'No step';
  const byStep = new Map();
  for (const s of steps) {
    const key = `${s.step_order}. ${s.name}`;
    byStep.set(key, [...(byStep.get(key) ?? []), s.state_name]);
  }
  return [...byStep].map(([step, states]) => `Step ${step} in ${states.join(', ')}`).join('; ');
}

// Roles (mockup 9, agreed 10 December 2026). A role says where its holders work
// and what they can do. Who reviews plans is not set here: a role reviews because
// it is a step in a state's approval chain. Four roles keep a fixed job and can
// only be renamed and described.
export default function RolesTab({ api, onDone, canManage = true }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState(null); // role object, or {} for a new role

  useEffect(() => {
    let active = true;
    api('/roles/manage')
      .then((d) => { if (active) setData(d); })
      .catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [api, reload]);

  if (error && !data) return <p role="alert" className="m-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>;
  if (!data) return <p className="p-4 text-sm text-[#4d6660]">Loading…</p>;

  const finished = async (text) => {
    setEditing(null);
    setReload((n) => n + 1);
    onDone(text);
    // New names and rules show on the other screens straight away.
    api('/roles').then((d) => applyRoleCatalog(d?.roles)).catch(() => {});
  };

  if (editing) return <RoleEditor api={api} role={editing} levels={data.levels} onCancel={() => setEditing(null)} onSaved={finished} />;

  const shaped = data.roles.filter((r) => !r.fixed);
  const fixed = data.roles.filter((r) => r.fixed);

  return (
    <div className="space-y-5 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm text-[#4d6660]">
          A role says where a person works and what they can see. Who reviews plans is not set here: a role reviews because it
          is a step in a state’s approval chain. {canManage ? 'So you can shape the roles to fit each state’s chain.' : 'Only the Super Administrator can change roles.'}
        </p>
        {canManage && <button type="button" className={ui.primary} onClick={() => setEditing({})}><Plus size={16} /> Add a role</button>}
      </div>

      <section className="rounded-xl border border-[#cddcd7] p-4">
        <h3 className="font-semibold text-[#17322d]">Roles you can shape</h3>
        <p className="text-sm text-[#4d6660]">Change the name, the levels it works at and what it can do. Built-in roles can be changed too, but not deleted.</p>
        <RoleTable roles={shaped} onEdit={canManage ? setEditing : null} />
      </section>

      <section className="rounded-xl border border-[#cddcd7] p-4">
        <h3 className="font-semibold text-[#17322d]">Roles with a fixed job</h3>
        <p className="text-sm text-[#4d6660]">The plan screens are built around these jobs, so only their name and description can change.</p>
        <RoleTable roles={fixed} onEdit={canManage ? setEditing : null} fixedJobs />
      </section>
    </div>
  );
}

function RoleTable({ roles, onEdit, fixedJobs = false }) {
  const th = 'px-2 py-2 text-left text-xs font-semibold text-[#4a6660]';
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-sm">
        <thead>
          <tr className="border-b border-[#e3ece9]">
            <th scope="col" className={th}>Role</th>
            <th scope="col" className={th}>Works at</th>
            <th scope="col" className={th}>{fixedJobs ? 'Its job' : 'Sees plans'}</th>
            <th scope="col" className={th}>{fixedJobs ? 'Reviews plans' : 'Reviews plans (from the chains)'}</th>
            <th scope="col" className={`${th} text-right`}>People</th>
            <th scope="col" className={th}><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {roles.map((r) => (
            <tr key={r.code} className="border-b border-[#eef3f1] align-top">
              <td className="px-2 py-2.5">
                <p className="font-semibold text-[#17322d]">
                  {r.name}
                  {!r.is_builtin && <span className="ml-1.5 text-xs font-normal text-[#4a6660]">added</span>}
                  {!r.is_active && <span className="ml-2 rounded-full bg-[#eef1f0] px-2 py-0.5 text-xs font-semibold text-[#3f4f4b]">Switched off</span>}
                </p>
                {r.description && <p className="text-xs text-[#2e4a44]">{r.description}</p>}
                {r.can_verify_results && !fixedJobs && <p className="text-xs text-[#4a6660]">Also verifies results from facilities in their area.</p>}
                {(r.can_edit_facilities || r.can_assign_roles || r.can_set_chain) && (
                  <p className="text-xs text-[#4a6660]">
                    Also, in their state: {[r.can_edit_facilities && 'edits facilities', r.can_assign_roles && 'gives roles', r.can_set_chain && 'sets the approval chain'].filter(Boolean).join(', ')}
                  </p>
                )}
                {r.updated_by_name && <p className="text-xs text-[#6b8580]">Changed by {r.updated_by_name} on {formatDate(r.updated_at)}</p>}
              </td>
              <td className="px-2 py-2.5">{levelsText(r.levels)}</td>
              <td className="px-2 py-2.5">{fixedJobs ? r.always : ACCESS_SHORT[r.plan_access]}</td>
              <td className="px-2 py-2.5">{reviewsText(r.chain_steps)}</td>
              <td className="px-2 py-2.5 text-right">{r.people}</td>
              <td className="px-2 py-2.5 text-right">
                {onEdit && r.code !== 'super_admin' && (
                  <button type="button" className={ui.secondary} aria-label={`Edit ${r.name}`} onClick={() => onEdit(r)}>
                    {fixedJobs ? 'Rename' : 'Edit'}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RoleEditor({ api, role, levels, onCancel, onSaved }) {
  const isNew = !role.code;
  const fixed = Boolean(role.fixed);
  const added = !isNew && !role.is_builtin;
  const [form, setForm] = useState({
    name: role.name ?? '',
    description: role.description ?? '',
    levels: role.levels ?? [],
    plan_access: role.plan_access ?? 'area',
    can_edit_facilities: Boolean(role.can_edit_facilities),
    can_assign_roles: Boolean(role.can_assign_roles),
    can_set_chain: Boolean(role.can_set_chain),
    can_verify_results: Boolean(role.can_verify_results)
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const stepLevels = new Set((role.chain_steps ?? []).map((s) => s.level_code));
  const inChain = (role.chain_steps ?? []).length > 0;

  async function call(method, path, body) {
    setBusy(true); setError('');
    try { onSaved((await api(path, { method, body })).message); }
    catch (e) { setError(e.data?.problems?.join(' ') || e.message); setBusy(false); }
  }

  const save = () => {
    if (isNew) return call('POST', '/roles', form);
    const body = fixed ? { name: form.name, description: form.description } : form;
    return call('PATCH', `/roles/${role.code}`, body);
  };

  return (
    <div className="max-w-3xl space-y-4 p-4">
      <div>
        <h3 className="text-lg font-semibold text-[#17322d]">{isNew ? 'Add a role' : `Edit ${role.name}`}</h3>
        {fixed && <p className="text-sm text-[#4d6660]">This role has a fixed job, so you can change its name and description only. {role.always}</p>}
        {!fixed && role.always && <p className="text-sm text-[#4d6660]">{role.always}</p>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={ui.label}>Name
          <input className={ui.field} value={form.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Programme Officer" />
        </label>
        <label className={ui.label}>Description (optional)
          <input className={ui.field} value={form.description} maxLength={500} onChange={(e) => set({ description: e.target.value })} />
        </label>
      </div>

      {!fixed && (
        <>
          <fieldset>
            <legend className="text-sm font-semibold text-[#17322d]">Works at</legend>
            <div className="mt-1 flex flex-wrap gap-4">
              {levels.map((l) => (
                <label key={l} className="inline-flex items-center gap-2 text-sm text-[#17322d]">
                  <input type="checkbox" checked={form.levels.includes(l)}
                    onChange={(e) => set({ levels: e.target.checked ? [...form.levels, l] : form.levels.filter((x) => x !== l) })} />
                  {LEVEL_WORD[l] ?? l}
                </label>
              ))}
            </div>
            {stepLevels.size > 0 && (
              <p className="mt-1 text-xs text-[#4d6660]">
                {[...stepLevels].map((l) => LEVEL_WORD[l] ?? l).join(' and ')} can’t be removed while this role is a step at that level in an approval chain.
              </p>
            )}
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold text-[#17322d]">Sees plans</legend>
            {ACCESS.map(([value, text, hint]) => (
              <label key={value} className="flex items-start gap-2 text-sm text-[#17322d]">
                <input type="radio" name="plan_access" className="mt-1" checked={form.plan_access === value}
                  disabled={value === 'none' && inChain} onChange={() => set({ plan_access: value })} />
                <span>{text}<span className="block text-xs text-[#4d6660]">{hint}</span></span>
              </label>
            ))}
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold text-[#17322d]">Can also (for holders at State level)</legend>
            <label className="flex items-start gap-2 text-sm text-[#17322d]">
              <input type="checkbox" className="mt-1" checked={form.can_edit_facilities} onChange={(e) => set({ can_edit_facilities: e.target.checked })} />
              <span>Edit facilities in their state</span>
            </label>
            <label className="flex items-start gap-2 text-sm text-[#17322d]">
              <input type="checkbox" className="mt-1" checked={form.can_assign_roles} onChange={(e) => set({ can_assign_roles: e.target.checked })} />
              <span>Give roles to people in their state, and approve new users there</span>
            </label>
            <label className="flex items-start gap-2 text-sm text-[#17322d]">
              <input type="checkbox" className="mt-1" checked={form.can_set_chain} onChange={(e) => set({ can_set_chain: e.target.checked })} />
              <span>Set the approval chain of their state</span>
            </label>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold text-[#17322d]">Verifies results</legend>
            <label className="flex items-start gap-2 text-sm text-[#17322d]">
              <input type="checkbox" className="mt-1" checked={form.can_verify_results} onChange={(e) => set({ can_verify_results: e.target.checked })} />
              <span>Verifies results from facilities in their area, like the M&amp;E Officer
                <span className="block text-xs text-[#4d6660]">Opens the Verification page. Holders at facility level never verify, so a facility does not check its own numbers.</span>
              </span>
            </label>
          </fieldset>

          <div className="rounded-lg bg-[#f0faf7] p-3 text-sm text-[#17322d]">
            <strong>Reviews plans:</strong> {inChain ? reviewsText(role.chain_steps) : 'not a step in any approval chain'}.
            {' '}Change this on the Approval chains tab.
          </div>
        </>
      )}

      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2 border-t border-[#e3ece9] pt-4">
        <button type="button" className={ui.primary} disabled={busy} onClick={save}>{busy ? 'Saving…' : isNew ? 'Add role' : 'Save role'}</button>
        <button type="button" className={ui.secondary} disabled={busy} onClick={onCancel}>Cancel</button>
        {added && (
          <button type="button" className={ui.secondary} disabled={busy}
            onClick={() => call('PATCH', `/roles/${role.code}`, { is_active: !role.is_active })}>
            {role.is_active ? 'Switch off' : 'Switch on'}
          </button>
        )}
        {added && role.people === 0 && (
          <button type="button" className={ui.danger} disabled={busy} onClick={() => call('DELETE', `/roles/${role.code}`)}>Delete role</button>
        )}
      </div>
    </div>
  );
}
