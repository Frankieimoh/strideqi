import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import MoveRequestForm from './MoveRequestForm.jsx';

// For LGA and facility staff: own profile, move requests and a read-only team list.
const field = 'mt-1 w-full rounded-lg border border-[#c9d8d4] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/15';
const formatDate = (v) => (v ? new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const STATUS = {
  pending: 'Waiting for review', released: 'Released, waiting for the new state', approved: 'Approved, waiting for its date',
  applied: 'Done', returned: 'Returned for clarification', rejected: 'Not approved', withdrawn: 'Withdrawn'
};

export default function MyAccount({ api }) {
  const [profile, setProfile] = useState(null);
  const [phone, setPhone] = useState('');
  const [moves, setMoves] = useState([]);
  const [team, setTeam] = useState(null);
  const [requesting, setRequesting] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.all([api('/me/profile'), api('/redeployments?status=all'), api('/me/team').catch(() => null)])
      .then(([p, m, t]) => {
        if (!active) return;
        setProfile(p);
        setPhone(p.user.phone || '');
        setMoves((m.requests || []).filter((r) => r.user.id === p.user.id));
        setTeam(t);
      })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [api, reload]);

  async function savePhone(event) {
    event.preventDefault();
    setError('');
    try {
      await api('/me/profile', { method: 'PUT', body: JSON.stringify({ phone: phone.trim() || null }) });
      setMessage('Profile saved.');
    } catch (err) {
      setError(err.message);
    }
  }

  async function withdraw(id) {
    setError('');
    try {
      const r = await api(`/redeployments/${id}/withdraw`, { method: 'POST', body: JSON.stringify({}) });
      setMessage(r.message);
      setReload((k) => k + 1);
    } catch (err) {
      setError(err.message);
    }
  }

  if (!profile) return <p role="status" className="text-sm text-[#65857e]">{error || 'Loading…'}</p>;
  const open = moves.find((m) => ['pending', 'released', 'approved'].includes(m.status));
  const last = moves[0];

  return (
    <div className="space-y-5">
      {message && <p role="status" className="rounded-lg bg-[#e6f4f0] p-3 text-sm text-[#064b3e]">{message}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <section aria-labelledby="profile-title" className="space-y-4 rounded-xl border border-[#dde7e4] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="profile-title" className="text-base font-semibold text-[#17322d]">Personal details</h2>
          <p className="text-sm text-[#4d6660]">Your role and place are set by the State CQI Coordinator.</p>
        </div>
        <form onSubmit={savePhone} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="text-xs text-[#4d6660]">Full name</p>
            <p className="mt-1 rounded-lg bg-[#f3f7f6] px-3 py-2 text-sm">{profile.user.full_name}</p>
          </div>
          <div>
            <p className="text-xs text-[#4d6660]">Role and place</p>
            <p className="mt-1 rounded-lg bg-[#f3f7f6] px-3 py-2 text-sm">{profile.roles.map((r) => `${r.role_label}, ${r.scope_label}`).join('; ') || 'No role'}</p>
          </div>
          <div>
            <p className="text-xs text-[#4d6660]">Email address</p>
            <p className="mt-1 rounded-lg bg-[#f3f7f6] px-3 py-2 text-sm">{profile.user.email}</p>
          </div>
          <label className="block text-xs text-[#4d6660]">
            Phone number
            <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className={field} />
          </label>
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-4">
            <button type="submit" className="rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066a60]">Save phone number</button>
            {!open && !requesting && (
              <button type="button" onClick={() => { setRequesting(true); setMessage(''); }} className="inline-flex items-center rounded-lg border border-[#087f73] bg-white px-4 py-2 text-sm font-semibold text-[#087f73] hover:bg-[#f3f7f6]">Request a move</button>
            )}
            <Link to="/account" className="inline-flex items-center rounded-lg border border-[#087f73] bg-white px-4 py-2 text-sm font-semibold text-[#087f73] hover:bg-[#f3f7f6]">Change email or password</Link>
          </div>
        </form>

        {requesting && (
          <MoveRequestForm api={api} currentRole={profile.roles[0]?.role_code}
            onCancel={() => setRequesting(false)}
            onSent={(msg) => { setRequesting(false); setMessage(msg); setReload((k) => k + 1); }} />
        )}

        {last && (
          <div role="status" className={`space-y-1 rounded-lg border p-3 text-sm ${open ? 'border-[#c8daf3] bg-[#f2f7fd] text-[#1d4f91]' : 'border-[#dde7e4] bg-[#f7faf9] text-[#2e4a44]'}`}>
            <p className="font-semibold">Move request: {STATUS[last.status] || last.status}</p>
            <p>To {last.to.role_label} at {last.to.place}, from {formatDate(last.effective_date)}.</p>
            {open && <p className="text-xs">{last.stage}. Until it is approved and the date arrives, you keep your current access.</p>}
            {last.decision_note && <p className="text-xs">Note from the coordinator: {last.decision_note}</p>}
            {last.can_withdraw && (
              <button type="button" onClick={() => withdraw(last.id)} className="mt-1 rounded-lg border border-[#a9c4ea] bg-white px-3 py-1.5 text-xs font-semibold text-[#1d4f91]">Withdraw request</button>
            )}
          </div>
        )}
      </section>

      {team && (
        <section aria-labelledby="team-title" className="rounded-xl border border-[#dde7e4] bg-white">
          <div className="border-b border-[#edf2f0] p-4">
            <h2 id="team-title" className="text-base font-semibold text-[#17322d]">{team.scope === 'lga' ? 'CQI users in your LGA' : 'Your facility CQI team'}</h2>
            <p className="text-sm text-[#4d6660]">Read-only. Ask the State CQI Coordinator to add or change people.</p>
          </div>
          <ul>
            {team.team.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-[#edf2f0] px-4 py-3 last:border-0">
                <div>
                  <p className="font-semibold text-[#17322d]">{t.full_name}</p>
                  {t.email && <p className="text-xs text-[#65857e]">{t.email}</p>}
                </div>
                <p className="text-sm text-[#2e4a44]">{t.roles.map((r) => (team.scope === 'lga' || team.multi_place ? `${r.role_label}, ${r.scope_label}` : r.role_label)).join('; ')}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
