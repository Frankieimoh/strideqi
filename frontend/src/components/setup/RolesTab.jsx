import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { applyRoleCatalog } from '../../lib/roles.js';
import { formatDate, ui } from '../locations/shared.js';

const LEVEL_WORD = { national: 'National', state: 'State', lga: 'LGA', facility: 'Facility' };
const levelsText = (levels) => (levels ?? []).map((l) => LEVEL_WORD[l] ?? l).join(', ');

// Roles (mockup 2). Built-in roles can be renamed and described; what they can
// do is fixed in StrideQI. Roles the Super Administrator adds have a name,
// levels, and two switches: see plans in their area, and be an approval step.
export default function RolesTab({ api, onDone }) {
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
    // New names show on the other screens straight away.
    api('/roles').then((d) => applyRoleCatalog(d?.roles)).catch(() => {});
  };

  if (editing) return <RoleEditor api={api} role={editing} levels={data.levels} onCancel={() => setEditing(null)} onSaved={finished} />;

  const builtin = data.roles.filter((r) => r.is_builtin);
  const added = data.roles.filter((r) => !r.is_builtin);

  return (
    <div className="space-y-5 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm text-[#4d6660]">
          The roles people can be given. You can rename any role. What a built-in role can do is fixed in StrideQI.
          Roles you add are given by the Super Administrator on the Users screen.
        </p>
        <button type="button" className={ui.primary} onClick={() => setEditing({})}><Plus size={16} /> Add a role</button>
      </div>

      <section>
        <h3 className="font-semibold text-[#17322d]">Roles you added</h3>
        {added.length === 0
          ? <p className="mt-1 text-sm text-[#4d6660]">None yet.</p>
          : <RoleList roles={added} onEdit={setEditing} />}
      </section>

      <section>
        <h3 className="font-semibold text-[#17322d]">Built-in roles</h3>
        <RoleList roles={builtin} onEdit={setEditing} />
      </section>
    </div>
  );
}

function RoleList({ roles, onEdit }) {
  return (
    <ul className="mt-2 divide-y divide-[#e3ece9] rounded-xl border border-[#cddcd7]">
      {roles.map((r) => (
        <li key={r.code} className="flex flex-wrap items-start justify-between gap-3 p-3">
          <div className="min-w-0 max-w-3xl">
            <p className="font-semibold text-[#17322d]">
              {r.name}
              {!r.is_active && <span className="ml-2 rounded-full bg-[#eef1f0] px-2 py-0.5 text-xs font-semibold text-[#3f4f4b]">Switched off</span>}
            </p>
            <p className="text-sm text-[#4d6660]">
              {levelsText(r.levels)} level · {r.people} {r.people === 1 ? 'person' : 'people'}
              {r.chain_steps ? ` · step in ${r.chain_steps} approval chain${r.chain_steps === 1 ? '' : 's'}` : ''}
            </p>
            {r.description && <p className="mt-1 text-sm text-[#2e4a44]">{r.description}</p>}
            <p className="mt-1 text-xs text-[#4a6660]">
              {r.is_builtin
                ? r.fixed_rules
                : [r.can_view_plans ? 'Sees the plans in their area' : 'Does not see plans', r.can_review ? 'can be an approval step' : 'not an approval step'].join(', ') + '.'}
            </p>
            {r.updated_by_name && <p className="text-xs text-[#6b8580]">Changed by {r.updated_by_name} on {formatDate(r.updated_at)}</p>}
          </div>
          {r.code !== 'super_admin' && <button type="button" className={ui.secondary} onClick={() => onEdit(r)}>Edit</button>}
        </li>
      ))}
    </ul>
  );
}

function RoleEditor({ api, role, levels, onCancel, onSaved }) {
  const isNew = !role.code;
  const builtin = Boolean(role.is_builtin);
  const [form, setForm] = useState({
    name: role.name ?? '',
    description: role.description ?? '',
    levels: role.levels ?? [],
    can_view_plans: role.can_view_plans ?? true,
    can_review: role.can_review ?? false
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  async function call(method, path, body) {
    setBusy(true); setError('');
    try { onSaved((await api(path, { method, body })).message); }
    catch (e) { setError(e.message); setBusy(false); }
  }

  const save = () => {
    if (isNew) return call('POST', '/roles', form);
    const body = builtin ? { name: form.name, description: form.description } : form;
    return call('PATCH', `/roles/${role.code}`, body);
  };

  return (
    <div className="space-y-4 p-4">
      <div>
        <h3 className="text-lg font-semibold text-[#17322d]">{isNew ? 'Add a role' : `Edit ${role.name}`}</h3>
        {builtin && <p className="text-sm text-[#4d6660]">Built-in role. You can change its name and description. What it can do is fixed: {role.fixed_rules}</p>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={ui.label}>Name
          <input className={ui.field} value={form.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Clinical Mentor" />
        </label>
        <label className={ui.label}>Description (optional)
          <input className={ui.field} value={form.description} maxLength={500} onChange={(e) => set({ description: e.target.value })} />
        </label>
      </div>

      {!builtin && (
        <>
          <fieldset>
            <legend className={ui.label}>Levels it is given at</legend>
            <div className="mt-1 flex flex-wrap gap-3">
              {levels.map((l) => (
                <label key={l} className="inline-flex items-center gap-2 text-sm text-[#17322d]">
                  <input type="checkbox" checked={form.levels.includes(l)}
                    onChange={(e) => set({ levels: e.target.checked ? [...form.levels, l] : form.levels.filter((x) => x !== l) })} />
                  {LEVEL_WORD[l] ?? l}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className={ui.label}>What people with this role can do</legend>
            <label className="flex items-start gap-2 text-sm text-[#17322d]">
              <input type="checkbox" className="mt-1" checked={form.can_view_plans}
                onChange={(e) => set({ can_view_plans: e.target.checked, can_review: e.target.checked && form.can_review })} />
              <span>See the CQI plans, reports and dashboard in their area (read only)</span>
            </label>
            <label className="flex items-start gap-2 text-sm text-[#17322d]">
              <input type="checkbox" className="mt-1" checked={form.can_review}
                onChange={(e) => set({ can_review: e.target.checked, can_view_plans: e.target.checked || form.can_view_plans })} />
              <span>Be a step in an approval chain (needs a level above facility, and sees the plans)</span>
            </label>
          </fieldset>
        </>
      )}

      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2 border-t border-[#e3ece9] pt-4">
        <button type="button" className={ui.primary} disabled={busy} onClick={save}>{busy ? 'Saving…' : isNew ? 'Add role' : 'Save'}</button>
        <button type="button" className={ui.secondary} disabled={busy} onClick={onCancel}>Cancel</button>
        {!isNew && !builtin && (
          <button type="button" className={ui.secondary} disabled={busy}
            onClick={() => call('PATCH', `/roles/${role.code}`, { is_active: !role.is_active })}>
            {role.is_active ? 'Switch off' : 'Switch on'}
          </button>
        )}
        {!isNew && !builtin && role.people === 0 && (
          <button type="button" className={ui.danger} disabled={busy} onClick={() => call('DELETE', `/roles/${role.code}`)}>Delete role</button>
        )}
      </div>
    </div>
  );
}
