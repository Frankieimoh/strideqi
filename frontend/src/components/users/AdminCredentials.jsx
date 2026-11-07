import { useState } from 'react';
import { Copy, KeyRound, Mail } from 'lucide-react';

const field = 'mt-1 w-full rounded-lg border border-[#c9d8d4] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/20';
const label = 'block text-sm font-semibold text-[#2e4a44]';
const primary = 'rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066b61] disabled:opacity-60';
const secondary = 'inline-flex items-center gap-1.5 rounded-lg border border-[#c9d8d4] bg-white px-4 py-2 text-sm font-semibold text-[#17322d] hover:bg-[#f3f7f6]';

// Administrator actions on someone else's sign-in details: correct their
// email, or issue a one-time temporary password when they have forgotten theirs.
export default function AdminCredentials({ api, user, onDone }) {
  const [mode, setMode] = useState(null); // 'email' | 'reset'
  const [email, setEmail] = useState(user.email);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [issued, setIssued] = useState(null); // { temporaryPassword, message }
  const [copied, setCopied] = useState(false);

  const open = (next) => { setMode(next); setReason(''); setError(''); setEmail(user.email); };

  async function send() {
    setBusy(true);
    setError('');
    try {
      if (mode === 'email') {
        const result = await api(`/admin/users/${user.id}/email`, { method: 'PUT', body: JSON.stringify({ email: email.trim(), reason: reason.trim() }) });
        onDone(result.message);
        return;
      }
      const result = await api(`/admin/users/${user.id}/reset-password`, { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) });
      setIssued(result);
      setMode(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(issued.temporaryPassword);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  if (issued) {
    return (
      <div role="status" className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        <p className="font-semibold">Temporary password for {user.full_name}</p>
        <div className="flex flex-wrap items-center gap-2">
          <code className="rounded-md bg-white px-3 py-1.5 font-mono text-base tracking-wider text-[#17322d]">{issued.temporaryPassword}</code>
          <button type="button" onClick={copy} className={secondary}><Copy aria-hidden="true" className="h-4 w-4" />{copied ? 'Copied' : 'Copy'}</button>
        </div>
        <p>
          Give it to them in person or by phone, not in a group chat. They sign in with {issued.email} and this
          password, then must choose their own. It is shown only now; if it is lost, issue another.
        </p>
        <button type="button" onClick={() => onDone(issued.message)} className={primary}>Done</button>
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-lg bg-[#f7faf9] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-2 text-sm font-semibold text-[#17322d]">Sign-in details</h3>
        <button type="button" onClick={() => open('email')} className={secondary}><Mail aria-hidden="true" className="h-4 w-4" />Change email</button>
        {user.account_status !== 'suspended' && (
          <button type="button" onClick={() => open('reset')} className={secondary}><KeyRound aria-hidden="true" className="h-4 w-4" />Reset password</button>
        )}
      </div>

      {mode === 'email' && (
        <label className={label}>
          New email address
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={field} autoComplete="off" />
        </label>
      )}
      {mode === 'reset' && (
        <p className="text-sm text-[#4d6660]">
          This gives {user.full_name} a one-time temporary password and signs them out everywhere. They choose a new password at their next sign-in.
        </p>
      )}
      {mode && (
        <>
          <label className={label}>
            {mode === 'email' ? 'Reason for the change' : 'Reason for the reset'}
            <input value={reason} onChange={(e) => setReason(e.target.value)} className={field}
              placeholder={mode === 'email' ? 'e.g. Typo at registration' : 'e.g. Forgot password, called the office'} />
          </label>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || reason.trim().length < 5 || (mode === 'email' && !email.trim())} onClick={send} className={primary}>
              {busy ? 'Saving…' : mode === 'email' ? 'Save email' : 'Issue temporary password'}
            </button>
            <button type="button" onClick={() => setMode(null)} className={secondary}>Cancel</button>
          </div>
        </>
      )}
    </div>
  );
}
