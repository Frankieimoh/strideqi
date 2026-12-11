import { useState } from 'react';
import { Copy } from 'lucide-react';
import { RoleEditor } from './UserPanel.jsx';
import { CloseButton } from '../layout/PopUp.jsx';

const field = 'mt-1 w-full rounded-lg border border-[#b4c9c3] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/15';
const label = 'block text-sm font-semibold text-[#2e4a44]';
const primary = 'rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066a60] disabled:cursor-not-allowed disabled:bg-[#b9cec9]';
const secondary = 'inline-flex items-center gap-1.5 rounded-lg border border-[#b4c9c3] bg-white px-4 py-2 text-sm font-semibold text-[#2e4a44] hover:bg-[#f3f8f6] disabled:opacity-60';

// Only the id for the role's level is sent (same rule as in UserPanel).
function placeIds({ scopeType, place }) {
  return {
    stateId: scopeType === 'state' ? place.stateId || null : null,
    lgaId: scopeType === 'lga' ? place.lgaId || null : null,
    facilityId: scopeType === 'facility' ? place.facilityId || null : null
  };
}

const emptyRole = { roleCode: '', scopeType: '', place: { stateId: '', lgaId: '', facilityId: '' } };

// The Super Administrator, or a State CQI Coordinator for their own state,
// adds a user directly (mockup 5, agreed 8 December 2026; coordinators from
// 11 December). The account is active at once with one role; StrideQI shows a
// temporary password once, and the person must replace it at first sign-in.
export default function AddUserPanel({ api, isSuper, allowedStates, onClose, onDone }) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState(emptyRole);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(null); // { message, email, temporaryPassword }
  const [copied, setCopied] = useState(false);

  const placeChosen = role.scopeType === 'national'
    || (role.scopeType === 'state' && role.place.stateId)
    || (role.scopeType === 'lga' && role.place.lgaId)
    || (role.scopeType === 'facility' && role.place.facilityId);
  const ready = fullName.trim().length >= 2 && email.trim() && role.roleCode && placeChosen;

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api('/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: email.trim(),
          roleCode: role.roleCode,
          scopeType: role.scopeType,
          ...placeIds(role),
          note: note.trim()
        })
      });
      setCreated(result);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(created.temporaryPassword);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  if (created) {
    return (
      <section aria-labelledby="add-user-title" className="space-y-3 p-5">
        <h2 id="add-user-title" className="text-lg font-semibold text-[#17322d]">User added</h2>
        <div role="status" className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-semibold">{created.message}</p>
          <div className="flex flex-wrap items-center gap-2">
            <span>Temporary password:</span>
            <code className="rounded-md bg-white px-3 py-1.5 font-mono text-base tracking-wider text-[#17322d]">{created.temporaryPassword}</code>
            <button type="button" onClick={copy} className={secondary}><Copy aria-hidden="true" className="h-4 w-4" />{copied ? 'Copied' : 'Copy'}</button>
          </div>
          <p>
            Give it to them in person or by phone, not in a group chat. They sign in with {created.email} and this
            password, then must choose their own. It is shown only now; if it is lost, use Reset password on their account.
          </p>
        </div>
        <button type="button" onClick={() => onDone(`${fullName.trim()} was added.`)} className={primary}>Done</button>
      </section>
    );
  }

  return (
    <section aria-labelledby="add-user-title" className="p-5">
      <form onSubmit={save} className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="add-user-title" className="text-lg font-semibold text-[#17322d]">Add user</h2>
            <p className="text-sm text-[#4d6660]">{isSuper ? 'The account is active at once, with no approval step.' : 'For your state. The account is active at once, with no approval step.'}</p>
          </div>
          <CloseButton onClick={onClose} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={label}>
            Full name
            <input value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={180} className={field} autoComplete="off" required />
          </label>
          <label className={label}>
            Email address (they sign in with this)
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} className={field} autoComplete="off" required />
          </label>
        </div>
        <RoleEditor api={api} isSuper={isSuper} allowedStates={allowedStates} value={role} onChange={setRole} idPrefix="add-user" />
        <label className={label}>
          Note for the record (optional)
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} className={field} placeholder="For example: new Focal Person after a staff change" />
        </label>
        <p className="rounded-lg bg-[#e6f4f0] p-3 text-sm text-[#064b3e]">
          StrideQI makes a temporary password for you to give to the person. They must choose their own password when they first sign in.
        </p>
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} className={secondary}>Cancel</button>
          <button type="submit" disabled={!ready || busy} className={primary}>{busy ? 'Adding…' : 'Add user'}</button>
        </div>
      </form>
    </section>
  );
}
