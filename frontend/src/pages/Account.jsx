import { useEffect, useState } from 'react';
import { ArrowLeft, Eye, EyeOff } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useApi } from '../lib/api.js';

const field = 'mt-1 w-full rounded-lg border border-[#c9d8d4] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/20';
const label = 'block text-sm font-semibold text-[#2e4a44]';
const primary = 'rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066b61] disabled:opacity-60';

function PasswordInput({ id, value, onChange, autoComplete, show }) {
  return <input id={id} type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} className={field} />;
}

// Every signed-in user: change your own email address or password.
// Both need the current password. A password change signs you out.
export default function Account({ token, onSessionExpired, onPasswordChanged }) {
  const api = useApi(token, onSessionExpired);
  const navigate = useNavigate();
  // Back to the page they came from (My Profile, Users, ...); the dashboard if they opened this page directly.
  const goBack = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/dashboard'));
  const [current, setCurrent] = useState('');
  const [emailForm, setEmailForm] = useState({ email: '', currentPassword: '' });
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState({ email: '', password: '' });

  useEffect(() => {
    let active = true;
    api('/me/profile').then((p) => { if (active) setCurrent(p.user.email); }).catch(() => {});
    return () => { active = false; };
  }, [api]);

  async function saveEmail(e) {
    e.preventDefault();
    setBusy('email');
    setMessage('');
    setError({ email: '', password: '' });
    try {
      const result = await api('/me/email', { method: 'PUT', body: JSON.stringify({ email: emailForm.email.trim(), currentPassword: emailForm.currentPassword }) });
      setCurrent(result.email);
      setEmailForm({ email: '', currentPassword: '' });
      setMessage(result.message);
    } catch (err) {
      setError({ email: err.message, password: '' });
    } finally {
      setBusy('');
    }
  }

  async function savePassword(e) {
    e.preventDefault();
    setMessage('');
    setError({ email: '', password: '' });
    if (pw.newPassword !== pw.confirm) {
      setError({ email: '', password: 'The two new passwords do not match.' });
      return;
    }
    setBusy('password');
    try {
      const result = await api('/me/password', { method: 'PUT', body: JSON.stringify({ currentPassword: pw.currentPassword, newPassword: pw.newPassword }) });
      onPasswordChanged(result.message);
    } catch (err) {
      setError({ email: '', password: err.message });
      setBusy('');
    }
  }

  const tooShort = pw.newPassword.length > 0 && pw.newPassword.length < 12;

  return (
    <div className="max-w-3xl space-y-5">
      <button type="button" onClick={goBack}
        className="inline-flex items-center gap-1.5 rounded-lg border border-[#c9d8d4] bg-white px-3 py-1.5 text-sm font-semibold text-[#17322d] hover:bg-[#f3f7f6]">
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        Back
      </button>
      <div>
        <h2 className="text-2xl font-bold text-[#17322d]">Sign-in details</h2>
        <p className="text-sm text-[#4d6660]">Change the email address and password you sign in with. Both need your current password.</p>
      </div>

      {message && <p role="status" className="rounded-lg bg-[#e6f4f0] p-3 text-sm text-[#064b3e]">{message}</p>}

      <form onSubmit={saveEmail} aria-labelledby="email-title" className="space-y-4 rounded-xl border border-[#dde7e4] bg-white p-5">
        <div>
          <h3 id="email-title" className="text-base font-semibold text-[#17322d]">Email address</h3>
          <p className="text-sm text-[#4d6660]">You sign in with <span className="font-semibold text-[#17322d]">{current || '…'}</span></p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={label}>
            New email address
            <input type="email" value={emailForm.email} onChange={(e) => setEmailForm((f) => ({ ...f, email: e.target.value }))} autoComplete="email" className={field} />
          </label>
          <label className={label} htmlFor="email-current">
            Current password
            <PasswordInput id="email-current" value={emailForm.currentPassword} onChange={(v) => setEmailForm((f) => ({ ...f, currentPassword: v }))} autoComplete="current-password" show={false} />
          </label>
        </div>
        {error.email && <p role="alert" className="text-sm text-red-700">{error.email}</p>}
        <button type="submit" disabled={busy === 'email' || !emailForm.email.trim() || !emailForm.currentPassword} className={primary}>
          {busy === 'email' ? 'Saving…' : 'Change email'}
        </button>
      </form>

      <form onSubmit={savePassword} aria-labelledby="password-title" className="space-y-4 rounded-xl border border-[#dde7e4] bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 id="password-title" className="text-base font-semibold text-[#17322d]">Password</h3>
            <p className="text-sm text-[#4d6660]">At least 12 characters. You will be signed out and sign in again with the new one.</p>
          </div>
          <button type="button" onClick={() => setShow((s) => !s)} className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#087f73]">
            {show ? <EyeOff aria-hidden="true" className="h-4 w-4" /> : <Eye aria-hidden="true" className="h-4 w-4" />}
            {show ? 'Hide passwords' : 'Show passwords'}
          </button>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className={label} htmlFor="pw-current">
            Current password
            <PasswordInput id="pw-current" value={pw.currentPassword} onChange={(v) => setPw((p) => ({ ...p, currentPassword: v }))} autoComplete="current-password" show={show} />
          </label>
          <label className={label} htmlFor="pw-new">
            New password
            <PasswordInput id="pw-new" value={pw.newPassword} onChange={(v) => setPw((p) => ({ ...p, newPassword: v }))} autoComplete="new-password" show={show} />
            {tooShort && <span className="mt-1 block text-xs font-normal text-[#8a4b08]">{12 - pw.newPassword.length} more characters needed</span>}
          </label>
          <label className={label} htmlFor="pw-confirm">
            New password again
            <PasswordInput id="pw-confirm" value={pw.confirm} onChange={(v) => setPw((p) => ({ ...p, confirm: v }))} autoComplete="new-password" show={show} />
          </label>
        </div>
        {error.password && <p role="alert" className="text-sm text-red-700">{error.password}</p>}
        <button type="submit" disabled={busy === 'password' || !pw.currentPassword || pw.newPassword.length < 12 || !pw.confirm} className={primary}>
          {busy === 'password' ? 'Saving…' : 'Change password'}
        </button>
      </form>
    </div>
  );
}
