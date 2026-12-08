import { useEffect, useState } from 'react';
import GeoPicker from './GeoPicker.jsx';
import AdminCredentials from './AdminCredentials.jsx';
import MoveRequestForm from './MoveRequestForm.jsx';
import { ROLE_LABELS, assignableRoles, scopesFor, SCOPE_WORD } from '../../lib/roles.js';

const field = 'mt-1 w-full rounded-lg border border-[#b4c9c3] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/15';
const label = 'block text-sm font-semibold text-[#2e4a44]';
const primary = 'rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066a60] disabled:cursor-not-allowed disabled:bg-[#b9cec9]';
const secondary = 'rounded-lg border border-[#b4c9c3] bg-white px-4 py-2 text-sm font-semibold text-[#2e4a44] hover:bg-[#f3f8f6] disabled:opacity-60';
const danger = 'rounded-lg border border-[#f3c3ba] bg-white px-4 py-2 text-sm font-semibold text-[#8f2b1c] hover:bg-[#fdf3f1] disabled:opacity-60';

const formatDate = (v) => (v ? new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

/** Role + scope + place editor. Returns the API body through onChange. Also used by AddUserPanel. */
export function RoleEditor({ api, isSuper, allowedStates, value, onChange, idPrefix }) {
  const roles = assignableRoles(isSuper);
  const scopes = scopesFor(value.roleCode, isSuper);
  const setRole = (roleCode) => onChange({ ...value, roleCode, scopeType: scopesFor(roleCode, isSuper)[0] || '' });
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          Role
          <select id={`${idPrefix}-role`} value={value.roleCode} onChange={(e) => setRole(e.target.value)} className={field}>
            <option value="">Select role</option>
            {roles.map((code) => <option key={code} value={code}>{ROLE_LABELS[code]}</option>)}
          </select>
        </label>
        {scopes.length > 1 && (
          <label className={label}>
            Level
            <select id={`${idPrefix}-level`} value={value.scopeType} onChange={(e) => onChange({ ...value, scopeType: e.target.value })} className={field}>
              {scopes.map((s) => <option key={s} value={s}>{SCOPE_WORD[s]}</option>)}
            </select>
          </label>
        )}
      </div>
      {value.scopeType && value.scopeType !== 'national' && (
        <GeoPicker api={api} depth={value.scopeType} value={value.place} allowedStates={allowedStates} idPrefix={idPrefix}
          onChange={(place) => onChange({ ...value, place })} />
      )}
      {!isSuper && (
        <p className="rounded-lg bg-[#f2f7fd] p-3 text-xs text-[#1d4f91]">
          Only the Super Administrator can assign Super Administrator, National Administrator, State Administrator, State CQI Coordinator and GON Administrator.
        </p>
      )}
    </div>
  );
}

function placeIds(editor) {
  const { scopeType, place } = editor;
  return {
    stateId: scopeType === 'state' ? place.stateId || null : null,
    lgaId: scopeType === 'lga' ? place.lgaId || null : null,
    facilityId: scopeType === 'facility' ? place.facilityId || null : null
  };
}

const editorReady = (e) => e.roleCode && e.scopeType && (e.scopeType === 'national'
  || (e.scopeType === 'state' && e.place.stateId) || (e.scopeType === 'lga' && e.place.lgaId) || (e.scopeType === 'facility' && e.place.facilityId));

export default function UserPanel({ api, userId, isSuper, allowedStates, onClose, onDone }) {
  const [detail, setDetail] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [editor, setEditor] = useState(null);
  const [editing, setEditing] = useState(null); // assignment id being changed
  const [mode, setMode] = useState(null); // 'return' | 'reject' | 'suspend' | 'reactivate' | 'move'
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api(`/admin/users/${userId}`)
      .then((data) => {
        if (!active) return;
        setDetail(data);
        const r = data.user.request;
        if (data.user.account_status === 'pending' && r) {
          const roleCode = r.national ? 'national_admin' : r.facility_id ? 'facility_focal' : r.lga_id ? 'lga_supervisor' : '';
          setEditor({ roleCode, scopeType: roleCode ? scopesFor(roleCode, isSuper)[0] : '', place: { stateId: r.state_id || '', lgaId: r.lga_id || '', facilityId: r.facility_id || '' } });
        }
      })
      .catch((err) => { if (active) setLoadError(err.message); });
    return () => { active = false; };
  }, [api, userId, isSuper]);

  async function run(path, body, message) {
    setBusy(true);
    setError('');
    try {
      const result = await api(path, { method: path.includes('/assignments/') ? 'PUT' : 'POST', body: JSON.stringify(body) });
      onDone(result?.message || message);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  if (loadError) return <section className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{loadError}</section>;
  if (!detail) return <section className="rounded-xl border border-[#cddcd7] bg-white p-5 text-sm text-[#4a6660]">Loading…</section>;

  const { user, history } = detail;
  const pending = user.account_status === 'pending';
  const r = user.request;
  const requested = r?.national ? 'National level' : r ? [r.facility_name, r.lga_name && `${r.lga_name} LGA`, r.state_name].filter(Boolean).join(', ') : '';
  const needsNote = ['return', 'reject', 'suspend', 'reactivate'].includes(mode);

  return (
    <section aria-labelledby="user-panel-title" className="space-y-4 rounded-xl border-2 border-[#087f73] bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="user-panel-title" className="text-lg font-semibold text-[#17322d]">{pending ? 'Review new account' : 'Manage user'}: {user.full_name}</h2>
          <p className="text-sm text-[#4d6660]">{user.email}{user.phone ? ` · ${user.phone}` : ''} · joined {formatDate(user.created_at)}</p>
          {pending && <p className="text-sm text-[#4d6660]">Asked for: {requested || 'no facility given'}</p>}
          {r?.clarification_note && (
            <p className="mt-1 text-sm text-[#8a4b08]">Returned for clarification on {formatDate(r.clarification_requested_at)}: “{r.clarification_note}”</p>
          )}
        </div>
        <button type="button" onClick={onClose} className={secondary}>Close</button>
      </div>

      {!user.can_manage && (
        <p className="rounded-lg bg-[#f7faf9] p-3 text-sm text-[#4d6660]">
          {user.roles.some((a) => a.role_code === 'super_admin') ? 'This account is protected.' : 'Only the Super Administrator can change this account.'}
        </p>
      )}

      {pending && user.can_manage && editor && (
        <div className="space-y-3">
          <RoleEditor api={api} isSuper={isSuper} allowedStates={allowedStates} value={editor} onChange={setEditor} idPrefix="approve" />
          <p className="text-xs text-[#4a6660]">Access is limited to this place. What they asked for is a starting point, not permission.</p>
        </div>
      )}

      {!pending && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-[#17322d]">Current roles</h3>
          {user.roles.length === 0 && <p className="text-sm text-[#4a6660]">No role yet.</p>}
          {user.roles.map((a) => (
            <div key={a.id} className="rounded-lg border border-[#cddcd7] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm"><b>{a.role_label}</b> · {a.scope_label} <span className="text-[#4a6660]">since {formatDate(a.since)}</span></p>
                {user.can_manage && editing !== a.id && a.role_code !== 'super_admin' && (
                  <button type="button" onClick={() => {
                    setMode(null);
                    setEditing(a.id);
                    setEditor({ roleCode: a.role_code, scopeType: a.scope_type, place: { stateId: a.state_id || '', lgaId: a.lga_id || '', facilityId: a.facility_id || '' } });
                  }} className={secondary}>Change</button>
                )}
              </div>
              {editing === a.id && editor && (
                <div className="mt-3 space-y-3">
                  <RoleEditor api={api} isSuper={isSuper} allowedStates={allowedStates} value={editor} onChange={setEditor} idPrefix={`edit-${a.id}`} />
                  <label className={label}>Reason for the change
                    <input value={note} onChange={(e) => setNote(e.target.value)} className={field} placeholder="For example: promoted to Focal Person" />
                  </label>
                  <div className="flex gap-2">
                    <button type="button" disabled={busy || !editorReady(editor) || note.trim().length < 5} className={primary}
                      onClick={() => run(`/admin/users/${user.id}/assignments/${a.id}`, { roleCode: editor.roleCode, scopeType: editor.scopeType, ...placeIds(editor), reason: note.trim() }, 'Role changed.')}>
                      Save role change
                    </button>
                    <button type="button" onClick={() => { setEditing(null); setNote(''); }} className={secondary}>Cancel</button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {mode === 'move' && (
        <MoveRequestForm api={api} userId={user.id} currentRole={user.roles[0]?.role_code} onCancel={() => setMode(null)} onSent={(msg) => onDone(msg)} />
      )}

      {needsNote && (
        <label className={label}>
          {{ return: 'What needs correcting (the applicant sees this)', reject: 'Reason for rejecting', suspend: 'Reason for suspending', reactivate: 'Reason for reactivating' }[mode]}
          <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} className={field} />
        </label>
      )}

      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}

      {user.can_manage && editing === null && mode !== 'move' && (
        <div className="flex flex-wrap items-center gap-2">
          {pending && !mode && (
            <>
              <button type="button" disabled={busy || !editor || !editorReady(editor)} className={primary}
                onClick={() => run(`/admin/registrations/${r.id}/approve`, { roleCode: editor.roleCode, scopeType: editor.scopeType, ...placeIds(editor) }, 'Approved.')}>
                Approve and assign role
              </button>
              <button type="button" onClick={() => { setMode('return'); setNote(''); }} className={secondary}>Return for clarification</button>
              <button type="button" onClick={() => { setMode('reject'); setNote(''); }} className={danger}>Reject</button>
            </>
          )}
          {!pending && !mode && (
            <>
              {user.account_status === 'approved' && user.roles.length > 0 && (
                <button type="button" onClick={() => setMode('move')} className={secondary}>Start a move</button>
              )}
              {user.account_status === 'approved'
                ? <button type="button" onClick={() => { setMode('suspend'); setNote(''); }} className={danger}>Suspend</button>
                : <button type="button" onClick={() => { setMode('reactivate'); setNote(''); }} className={secondary}>Reactivate</button>}
            </>
          )}
          {needsNote && (
            <>
              <button type="button" disabled={busy || note.trim().length < 5} className={mode === 'reject' || mode === 'suspend' ? danger : primary}
                onClick={() => {
                  if (mode === 'return') run(`/admin/registrations/${r.id}/clarify`, { note: note.trim() });
                  if (mode === 'reject') run(`/admin/registrations/${r.id}/reject`, { reason: note.trim() });
                  if (mode === 'suspend') run(`/admin/users/${user.id}/suspend`, { reason: note.trim() });
                  if (mode === 'reactivate') run(`/admin/users/${user.id}/reactivate`, { reason: note.trim() });
                }}>
                {{ return: 'Send back to applicant', reject: 'Reject registration', suspend: 'Suspend account', reactivate: 'Reactivate account' }[mode]}
              </button>
              <button type="button" onClick={() => setMode(null)} className={secondary}>Cancel</button>
            </>
          )}
          <span className="text-xs text-[#4a6660]">Every decision is recorded.</span>
        </div>
      )}

      {user.can_manage && editing === null && !mode && <AdminCredentials api={api} user={user} onDone={onDone} />}

      {!pending && history.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-[#17322d]">Role history</h3>
          <ol className="mt-2 space-y-1.5 border-l-2 border-[#e0e9e6] pl-4 text-sm">
            {history.map((h, i) => (
              <li key={i}>
                <b>{h.role_label}</b>, {h.scope_label}: {formatDate(h.started_at)} to {h.ended_at ? formatDate(h.ended_at) : 'now'}
                {(h.end_reason || h.start_reason) && <span className="text-[#4a6660]"> · {h.end_reason || h.start_reason}</span>}
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
