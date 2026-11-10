import { useState } from 'react';
import { useApi } from '../../lib/api.js';

const field = 'mt-1 w-full rounded-lg border border-[#b4c9c3] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/20';

// Shown on the sign-in page after signing in with a temporary password from
// an administrator. Not a <form> because it sits inside the sign-in form.
export default function ReplaceTemporaryPassword({ email, temporaryPassword, onDone }) {
  const api = useApi(null);
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    setError('');
    if (next !== confirm) {
      setError('The two passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await api('/auth/password/replace-temporary', {
        method: 'POST',
        body: JSON.stringify({ email, password: temporaryPassword, newPassword: next })
      });
      onDone(next);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div role="alert" className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <p className="font-semibold">Choose your own password</p>
      <p>You signed in with a temporary password from your administrator. Choose a new one of at least 12 characters to continue.</p>
      <label className="block font-semibold" htmlFor="new-password">
        New password
        <input id="new-password" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" className={field} />
      </label>
      <label className="block font-semibold" htmlFor="new-password-again">
        New password again
        <input id="new-password-again" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" className={field} />
      </label>
      {error && <p className="text-red-700">{error}</p>}
      <button type="button" disabled={busy || next.length < 12 || !confirm} onClick={save}
        className="rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
        {busy ? 'Saving…' : 'Save and sign in'}
      </button>
    </div>
  );
}
