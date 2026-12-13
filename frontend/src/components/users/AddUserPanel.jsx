import { useState } from 'react';
import { Copy } from 'lucide-react';
import GeoPicker from './GeoPicker.jsx';
import { ROLE_LABELS, ROLE_DESCRIPTIONS, SCOPE_WORD, assignableRoles, scopesFor } from '../../lib/roles.js';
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

const emptyPlace = { stateId: '', lgaId: '', facilityId: '' };

// Words for the level choice and for the hint under the place boxes.
const LEVEL_CHOICE = { national: 'All states (national)', state: 'One state', lga: 'One LGA', facility: 'One facility' };
const PLACE_HINT = {
  national: 'They will work across every state. No place to choose.',
  state: 'They will work across the whole state.',
  lga: 'They will work with every facility in this LGA.',
  facility: 'They will work at this facility only.'
};

function Part({ number, title, off = false, children }) {
  return (
    <fieldset className={`space-y-3 rounded-xl border border-[#d6e2df] p-4 ${off ? 'bg-[#f7faf9]' : ''}`}>
      <legend className={`flex items-center gap-2 px-1 text-sm font-semibold ${off ? 'text-[#7a918c]' : 'text-[#17322d]'}`}>
        <span aria-hidden="true" className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs text-white ${off ? 'bg-[#c3d3cf]' : 'bg-[#087f73]'}`}>{number}</span>
        {title}
      </legend>
      {children}
    </fieldset>
  );
}

// The Super Administrator, or a State CQI Coordinator for their own state,
// adds a user directly (mockup 5, agreed 8 December 2026; coordinators from
// 11 December). The account is active at once with one role; StrideQI shows a
// temporary password once, and the person must replace it at first sign-in.
// Since 13 December 2026 (mockup board 12) the form has three numbered parts:
// who they are (with an optional phone), their role, and where they work.
// A State CQI Coordinator with one state has that state filled in and locked.
export default function AddUserPanel({ api, isSuper, allowedStates, onClose, onDone }) {
  const lockedState = !isSuper && allowedStates?.length === 1 ? allowedStates[0] : '';
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState({ roleCode: '', scopeType: '', place: { ...emptyPlace, stateId: lockedState } });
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
          phone: phone.trim() || null,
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

  const roles = assignableRoles(isSuper);
  const scopes = scopesFor(role.roleCode, isSuper);
  // A new role starts at its first level; the state stays chosen.
  const chooseRole = (roleCode) => setRole({
    roleCode, scopeType: scopesFor(roleCode, isSuper)[0] || '', place: { ...emptyPlace, stateId: role.place.stateId || lockedState }
  });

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
            <p className="text-sm text-[#4d6660]">Fill in the three parts in order. The account is active at once, with no approval step.</p>
          </div>
          <CloseButton onClick={onClose} />
        </div>
        <Part number={1} title="Who they are">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={label}>
              Full name
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={180} className={field} autoComplete="off" required />
            </label>
            <label className={label}>
              Email address (they sign in with this)
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} className={field} autoComplete="off" required />
            </label>
            <label className={label}>
              Phone number (optional)
              <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} className={field} autoComplete="off" />
            </label>
          </div>
        </Part>

        <Part number={2} title="Their role">
          <label className={`${label} sm:w-1/2`}>
            Role
            <select id="add-user-role" value={role.roleCode} onChange={(e) => chooseRole(e.target.value)} className={field}>
              <option value="">Select role</option>
              {roles.map((code) => <option key={code} value={code}>{ROLE_LABELS[code]}</option>)}
            </select>
          </label>
          <p className="text-xs text-[#4a6660]">
            {isSuper
              ? 'Any role, at any level. You are the only one who appoints National Administrators, State Administrators, State CQI Coordinators and GON Administrators.'
              : `You can add these roles in your state: ${roles.map((code) => ROLE_LABELS[code]).join(', ')}.`}
          </p>
          {role.roleCode && (
            <p className="rounded-lg bg-[#eaf5f2] p-3 text-sm text-[#2e4a44]">
              <strong>{ROLE_LABELS[role.roleCode]}:</strong>{' '}
              {ROLE_DESCRIPTIONS[role.roleCode] || 'A role set up on System setup › Roles.'}{' '}
              Works at {scopes.map((s) => (s === 'national' ? 'national' : `${SCOPE_WORD[s]}`)).join(' or ')} level.
            </p>
          )}
        </Part>

        <Part number={3} title="Where they work" off={!role.roleCode}>
          {!role.roleCode ? (
            <p className="text-sm text-[#4a6660]">Pick a role first. Then choose the state, LGA or facility it covers.</p>
          ) : (
            <>
              {scopes.length > 1 && (
                <div role="radiogroup" aria-label={`This ${ROLE_LABELS[role.roleCode]} works for`}>
                  <p className="text-sm font-semibold text-[#2e4a44]">This {ROLE_LABELS[role.roleCode]} works for</p>
                  <div className="mt-1 flex flex-wrap gap-4">
                    {scopes.map((s) => (
                      <label key={s} className="flex items-center gap-2 text-sm text-[#17322d]">
                        <input type="radio" name="add-user-level" value={s} checked={role.scopeType === s}
                          onChange={() => setRole({ ...role, scopeType: s, place: { ...emptyPlace, stateId: role.place.stateId } })} />
                        {LEVEL_CHOICE[s]}
                      </label>
                    ))}
                  </div>
                </div>
              )}
              {role.scopeType && role.scopeType !== 'national' && (
                <GeoPicker api={api} depth={role.scopeType} value={role.place} allowedStates={allowedStates} idPrefix="add-user"
                  lockState={Boolean(lockedState)} labels={lockedState ? { state: 'State (your state)' } : {}}
                  onChange={(place) => setRole({ ...role, place })} />
              )}
              {role.scopeType && <p className="text-xs text-[#4a6660]">{PLACE_HINT[role.scopeType]}</p>}
            </>
          )}
        </Part>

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
