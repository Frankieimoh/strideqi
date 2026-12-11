import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MapPin, UserPlus } from 'lucide-react';
import { useApi } from '../lib/api.js';
import { ROLE_LABELS, givesRoles, roleCodeOf, scopeTypeOf } from '../lib/roles.js';
import UserPanel from '../components/users/UserPanel.jsx';
import AddUserPanel from '../components/users/AddUserPanel.jsx';
import PopUp from '../components/layout/PopUp.jsx';
import MovePanel from '../components/users/MovePanel.jsx';
import MyAccount from '../components/users/MyAccount.jsx';

const field = 'mt-1 w-full rounded-lg border border-[#b4c9c3] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/15';
const label = 'block text-xs font-semibold text-[#4d6660]';
const TABS = [['all', 'All users'], ['lga', 'By LGA'], ['role', 'By role'], ['moves', 'Redeployments'], ['pending', 'Pending approval']];
const STATUS_BADGE = {
  approved: ['Active', 'bg-[#d9efe9] text-[#064b3e]'],
  pending: ['Pending', 'bg-[#fff1d9] text-[#8a4b08]'],
  suspended: ['Suspended', 'bg-[#edf2f0] text-[#4d6660]']
};
const formatDay = (v) => (v ? new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const formatDate = (v) => (v ? new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

function Tile({ label: text, value, note, warn }) {
  return (
    <div className={`rounded-xl border bg-white p-4 ${warn ? 'border-[#f1d6a4]' : 'border-[#cddcd7]'}`}>
      <p className="text-sm text-[#4d6660]">{text}</p>
      <p className={`mt-1 text-2xl font-bold ${warn ? 'text-[#8a4b08]' : 'text-[#17322d]'}`}>{value}</p>
      <p className="text-xs text-[#4a6660]">{note}</p>
    </div>
  );
}

function Directory({ api, isSuper, states, reloadKey, onOpen, pendingOnly, stateView = '' }) {
  const [filters, setFilters] = useState({ q: '', stateId: stateView, lgaId: '', role: '', status: pendingOnly ? 'pending' : 'all' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [lgas, setLgas] = useState({ stateId: null, items: [] });
  const stateForLgas = filters.stateId || (states.length === 1 ? states[0].id : '');

  useEffect(() => {
    if (!stateForLgas) return undefined;
    let active = true;
    api(`/auth/registration/lgas?state_id=${stateForLgas}`).then((items) => { if (active) setLgas({ stateId: stateForLgas, items }); }).catch(() => {});
    return () => { active = false; };
  }, [api, stateForLgas]);

  const query = useMemo(() => {
    const p = new URLSearchParams({ page: String(page), pageSize: String(pageSize), status: pendingOnly ? 'pending' : filters.status });
    if (filters.q.trim()) p.set('q', filters.q.trim());
    if (filters.stateId) p.set('stateId', filters.stateId);
    if (filters.lgaId) p.set('lgaId', filters.lgaId);
    if (filters.role) p.set('role', filters.role);
    return p.toString();
  }, [filters, page, pageSize, pendingOnly]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      api(`/admin/users?${query}`).then((d) => { if (active) { setData(d); setError(''); } }).catch((err) => { if (active) setError(err.message); });
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [api, query, reloadKey]);

  const set = (key) => (e) => { setPage(1); setFilters((f) => ({ ...f, [key]: e.target.value, ...(key === 'stateId' ? { lgaId: '' } : {}) })); };
  const pages = data ? Math.max(1, Math.ceil(data.total / pageSize)) : 1;
  const lgaItems = lgas.stateId === stateForLgas ? lgas.items : [];

  return (
    <div>
      {!pendingOnly && (
        <div className="flex flex-wrap items-end gap-3 border-b border-[#e0e9e6] p-4">
          <label className={`${label} min-w-[220px] flex-1`}>Search users
            <input type="search" value={filters.q} onChange={set('q')} placeholder="Name or email" className={field} />
          </label>
          {isSuper && (
            <label className={label}>State
              <select value={filters.stateId} onChange={set('stateId')} className={field}>
                <option value="">All states</option>
                {states.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
          )}
          <label className={label}>LGA
            <select value={filters.lgaId} onChange={set('lgaId')} disabled={!stateForLgas} className={field}>
              <option value="">All LGAs</option>
              {lgaItems.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </label>
          <label className={label}>Role
            <select value={filters.role} onChange={set('role')} className={field}>
              <option value="">All roles</option>
              {Object.entries(ROLE_LABELS).filter(([code]) => isSuper || !['super_admin', 'national_admin'].includes(code))
                .map(([code, text]) => <option key={code} value={code}>{text}</option>)}
            </select>
          </label>
          <label className={label}>Account status
            <select value={filters.status} onChange={set('status')} className={field}>
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="pending">Pending approval</option>
              <option value="suspended">Suspended</option>
            </select>
          </label>
          <button type="button" onClick={() => { setPage(1); setFilters({ q: '', stateId: stateView, lgaId: '', role: '', status: pendingOnly ? 'pending' : 'all' }); }}
            className="rounded-lg border border-[#b4c9c3] bg-white px-3 py-2 text-sm font-semibold text-[#2e4a44]">Clear filters</button>
        </div>
      )}
      {error && <p role="alert" className="m-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {pendingOnly && (
        <p className="px-4 pt-4 text-sm text-[#4d6660]">New accounts have no access until you approve them and assign a role. Applicants you return see your note when they next sign in.</p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="bg-[#f7faf9] text-left text-xs uppercase tracking-wide text-[#2e4a44]">
            <tr>
              <th scope="col" className="px-4 py-3">User</th>
              <th scope="col" className="px-4 py-3">{pendingOnly ? 'Asked for' : 'Role and place'}</th>
              <th scope="col" className="px-4 py-3">Account</th>
              <th scope="col" className="px-4 py-3">Joined</th>
              <th scope="col" className="px-4 py-3"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {data?.users.map((u) => {
              const badge = STATUS_BADGE[u.account_status] || [u.account_status, 'bg-[#edf2f0]'];
              const pending = u.account_status === 'pending';
              const r = u.request;
              return (
                <tr key={u.id} className={`border-b border-[#e0e9e6] ${pending ? 'bg-[#fffaf1]' : ''}`}>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-[#17322d]">{u.full_name}</p>
                    <p className="text-xs text-[#4a6660]">{u.email}</p>
                  </td>
                  <td className="px-4 py-3 text-[#2e4a44]">
                    {pending
                      ? <>{r?.national ? 'National level' : [r?.facility_name, r?.lga_name && `${r.lga_name} LGA`, r?.state_name].filter(Boolean).join(', ') || 'No facility given'}
                          {r?.clarification_note && <span className="block text-xs text-[#8a4b08]">Returned for clarification</span>}</>
                      : u.roles.length ? u.roles.map((a) => <span key={a.id} className="block">{a.role_label} · {a.scope_label}</span>) : 'No role yet'}
                  </td>
                  <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${badge[1]}`}>{badge[0]}</span></td>
                  <td className="px-4 py-3 text-[#2e4a44]">{formatDate(u.created_at)}</td>
                  <td className="px-4 py-3 text-right">
                    {u.can_manage
                      ? <button type="button" onClick={() => onOpen(u.id)} aria-label={`${pending ? 'Review' : 'Manage'} ${u.full_name}`}
                          className="rounded-lg border border-[#087f73] bg-white px-3 py-1.5 text-sm font-semibold text-[#087f73] hover:bg-[#f0f8f6]">{pending ? 'Review' : 'Manage'}</button>
                      : <button type="button" onClick={() => onOpen(u.id)} className="text-xs text-[#4a6660] underline">View</button>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {data && data.users.length === 0 && (
          <p className="p-8 text-center text-sm text-[#4d6660]">{pendingOnly ? 'No accounts are waiting for approval.' : 'No users match your search.'}</p>
        )}
        {!data && !error && <p role="status" className="p-6 text-sm text-[#4a6660]">Loading users…</p>}
      </div>
      {data && data.total > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm text-[#4d6660]">
          <p>Showing {(page - 1) * pageSize + 1} to {Math.min(page * pageSize, data.total)} of {data.total} matching users</p>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="page-size">Rows per page</label>
            <select id="page-size" value={pageSize} onChange={(e) => { setPage(1); setPageSize(Number(e.target.value)); }} className="rounded-lg border border-[#b4c9c3] px-2 py-1.5">
              {[20, 50, 100, 500].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded-lg border border-[#b4c9c3] px-3 py-1.5 disabled:opacity-50">Previous</button>
            <span>Page {page} of {pages}</span>
            <button type="button" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="rounded-lg border border-[#b4c9c3] px-3 py-1.5 disabled:opacity-50">Next</button>
          </div>
        </div>
      )}
    </div>
  );
}

const filterField = 'rounded-lg border border-[#b4c9c3] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/20';

// State choice shared by the tiles and every tab, so the counts always agree.
function StateFilter({ states, stateView, onChange, id }) {
  return (
    <label htmlFor={id} className="flex flex-col text-xs font-semibold text-[#4d6660]">
      State
      <select id={id} value={stateView} onChange={(e) => onChange(e.target.value)} className={`mt-1 ${filterField}`}>
        <option value="">All states</option>
        {states.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
      </select>
    </label>
  );
}

function ByLga({ overview, showState, stateView, onStateChange }) {
  const [q, setQ] = useState('');
  const [gapsOnly, setGapsOnly] = useState(false);
  const term = q.trim().toLowerCase();
  const isGap = (l) => !l.supervisors.length || l.facilities_with_focal < l.facilities_total;
  const shown = overview.byLga.filter((l) => (!term || l.name.toLowerCase().includes(term)) && (!gapsOnly || isGap(l)));
  return (
    <div className="space-y-3 p-4">
      <p className="text-sm text-[#4d6660]">Each LGA needs an LGA CQI Supervisor, and each supported facility a Facility CQI Focal Person. Gaps are marked in amber.</p>
      <div className="flex flex-wrap items-end gap-3">
        {showState && <StateFilter id="lga-state" states={overview.states} stateView={stateView} onChange={onStateChange} />}
        <label htmlFor="lga-search" className="flex flex-col text-xs font-semibold text-[#4d6660]">
          LGA
          <input id="lga-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search LGA name" className={`mt-1 ${filterField}`} />
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm text-[#2e4a44]">
          <input type="checkbox" checked={gapsOnly} onChange={(e) => setGapsOnly(e.target.checked)} className="h-4 w-4 accent-[#087f73]" />
          Only LGAs with gaps
        </label>
        <p className="pb-2 text-sm text-[#4a6660]">{shown.length} of {overview.byLga.length} LGAs</p>
      </div>
      {!shown.length && <p className="rounded-lg bg-[#f7faf9] p-4 text-sm text-[#4d6660]">No LGA matches these filters.</p>}
      {shown.map((l) => {
        const gap = !l.supervisors.length;
        return (
          <div key={l.id} className={`rounded-xl border p-4 ${gap ? 'border-[#f1d6a4] bg-[#fffaf1]' : 'border-[#cddcd7] bg-white'}`}>
            <div className="flex flex-wrap justify-between gap-2">
              <p className="font-semibold text-[#17322d]">{l.name} LGA <span className="font-normal text-[#4a6660]">· {l.state_name}</span></p>
              <p className="text-sm text-[#4d6660]">{l.active_users} active {l.active_users === 1 ? 'user' : 'users'}</p>
            </div>
            <p className={`mt-1 text-sm ${gap ? 'font-semibold text-[#8a4b08]' : 'text-[#2e4a44]'}`}>
              {gap ? 'No LGA CQI Supervisor' : `LGA CQI Supervisor: ${l.supervisors.join(', ')}`}
            </p>
            <p className="mt-1 text-sm text-[#2e4a44]">
              {l.facilities_with_focal} of {l.facilities_total} {l.facilities_total === 1 ? 'facility has' : 'facilities have'} a Focal Person
            </p>
            {l.focal_persons.length > 0 && (
              <ul className="mt-1 text-xs text-[#4d6660]">{l.focal_persons.map((f) => <li key={`${f.facility}-${f.name}`}>{f.facility}: {f.name}</li>)}</ul>
            )}
          </div>
        );
      })}
    </div>
  );
}

function ByRole({ overview, showState, stateView, onStateChange }) {
  return (
    <div className="space-y-3 p-4">
      {showState && <div className="flex"><StateFilter id="role-state" states={overview.states} stateView={stateView} onChange={onStateChange} /></div>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {overview.byRole.map((g) => (
        <div key={g.code} className="rounded-xl border border-[#cddcd7] p-4">
          <div className="flex justify-between gap-2">
            <p className="font-semibold text-[#17322d]">{g.label}</p>
            <p className="font-bold text-[#087f73]">{g.count}</p>
          </div>
          <p className="mt-1 text-sm text-[#2e4a44]">{g.names.length ? `${g.names.join(', ')}${g.more ? ` and ${g.more} more` : ''}` : 'Nobody yet'}</p>
        </div>
      ))}
      </div>
    </div>
  );
}

function Moves({ api, reloadKey, onOpen, isSuper, stateView = '' }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api('/redeployments').then((d) => { if (active) setData(d.requests); }).catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [api, reloadKey]);
  if (error) return <p role="alert" className="m-4 text-sm text-red-700">{error}</p>;
  if (!data) return <p role="status" className="p-4 text-sm text-[#4a6660]">Loading…</p>;
  // A move belongs to both the state it leaves and the state it goes to.
  const shown = stateView ? data.filter((m) => m.from.state_id === stateView || m.to.state_id === stateView) : data;
  return (
    <div className="space-y-3 p-4">
      <p className="text-sm text-[#4d6660]">
        {isSuper
          ? "All open move requests. You can act at any step, but each state's coordinator normally releases and accepts their own staff."
          : "Moves into, out of and within your state. A move to another state is released here first and then accepted by that state's coordinator."}
      </p>
      {shown.length === 0 && <p className="p-6 text-center text-sm text-[#4d6660]">No open move requests{stateView ? ' for this state' : ''}.</p>}
      {shown.map((m) => (
        <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#cddcd7] p-4">
          <div className="min-w-0 space-y-0.5">
            <p className="font-semibold text-[#17322d]">{m.user.name} <span className="font-normal text-[#4a6660]">· {m.from.role_code === m.to.role_code ? m.to.role_label : `${m.from.role_label} → ${m.to.role_label}`}</span></p>
            <p className="text-sm text-[#2e4a44]">{m.from.place} → {m.to.place} · from {formatDay(m.effective_date)}</p>
            <p className={`text-sm font-semibold ${m.can_act ? 'text-[#8a4b08]' : 'text-[#1d4f91]'}`}>{m.stage}</p>
          </div>
          <button type="button" onClick={() => onOpen(m.id)} className={m.can_act ? 'rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white' : 'rounded-lg border border-[#b4c9c3] px-4 py-2 text-sm font-semibold text-[#2e4a44]'}>
            {m.can_act ? { approve: 'Review and approve', release: 'Review and release', accept: 'Review and accept' }[m.step] : 'View'}
          </button>
        </div>
      ))}
    </div>
  );
}

export default function Users({ token, roles = [], onSessionExpired }) {
  const api = useApi(token, onSessionExpired);
  const [params, setParams] = useSearchParams();
  const isSuper = roles.some((r) => roleCodeOf(r) === 'super_admin' && scopeTypeOf(r) === 'national');
  const isCoord = roles.some((r) => scopeTypeOf(r) === 'state' && givesRoles(roleCodeOf(r)));
  const tab = TABS.some(([id]) => id === params.get('tab')) ? params.get('tab') : 'all';
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [openUser, setOpenUser] = useState(null);
  const [openMove, setOpenMove] = useState(null);
  const [adding, setAdding] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [moveCount, setMoveCount] = useState(0);
  const stateView = params.get('state') || '';
  const setStateView = (id) => {
    const next = new URLSearchParams(params);
    if (id) next.set('state', id); else next.delete('state');
    setParams(next);
  };

  useEffect(() => {
    if (!isSuper && !isCoord) return undefined;
    let active = true;
    Promise.all([api(`/admin/users/overview${stateView ? `?stateId=${stateView}` : ''}`), api('/redeployments')])
      .then(([o, m]) => { if (active) { setOverview(o); setMoveCount(m.requests.filter((r) => r.can_act).length); } })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [api, isSuper, isCoord, reloadKey, stateView]);

  if (!isSuper && !isCoord) {
    return (
      <div className="space-y-5">
        <div>
          <h2 className="text-2xl font-bold text-[#17322d]">My Profile</h2>
          <p className="text-sm text-[#4d6660]">Your profile, move requests and the people you work with.</p>
        </div>
        <MyAccount api={api} />
      </div>
    );
  }

  const done = (text) => {
    setOpenUser(null);
    setOpenMove(null);
    setAdding(false);
    setMessage(text);
    setReloadKey((k) => k + 1);
  };
  const scopeText = isSuper ? 'All states (national)' : overview ? overview.states.map((s) => `${s.name} State`).join(', ') : '';
  // The Super Administrator always gets the state choice, even while only one state is live.
  const showStateFilter = Boolean(overview) && (isSuper || overview.states.length > 1);
  const pickable = showStateFilter;
  const t = overview?.tiles;

  return (
    <div className="space-y-5">
      <div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 className="text-2xl font-bold text-[#17322d]">Users</h2>
          {(isSuper || isCoord) && (
            <button type="button" onClick={() => { setMessage(''); setOpenUser(null); setOpenMove(null); setAdding(true); }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066a60]">
              <UserPlus aria-hidden="true" className="h-4 w-4" /> Add user
            </button>
          )}
        </div>
        <p className="max-w-3xl text-sm text-[#4d6660]">
          {isSuper
            ? 'Every user in every state. You are the only role that appoints National Administrators, State Administrators, State CQI Coordinators and GON Administrators.'
            : 'Users in your state. You approve new registrations and assign LGA CQI Supervisors, Facility Focal Persons, Team Members and state or LGA M&E Officers.'}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          {scopeText && (
            <p className="inline-flex items-center gap-1.5 rounded-full bg-[#e6f4f0] px-3 py-1 text-xs font-semibold text-[#064b3e]">
              <MapPin aria-hidden="true" className="h-3.5 w-3.5" /> Scope: {scopeText}
            </p>
          )}
          {pickable && (
            <label className="flex items-center gap-2 text-sm font-semibold text-[#2e4a44]">
              Showing
              <select aria-label="Show users for state" value={stateView} onChange={(e) => setStateView(e.target.value)}
                className="rounded-lg border border-[#b4c9c3] bg-white px-3 py-1.5 text-sm font-normal text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/20">
                <option value="">All states</option>
                {overview.states.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
          )}
        </div>
      </div>

      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="rounded-lg bg-[#e6f4f0] p-3 text-sm text-[#064b3e]">{message}</p>}

      {t && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Tile label="Active users" value={t.active} note="Signed in with a role" />
          <Tile label="Pending approval" value={t.pending} note="No access until approved" warn={t.pending > 0} />
          <Tile label="LGAs without a supervisor" value={t.lgas_without_supervisor} note={`Of ${t.lgas_total} LGAs`} warn={t.lgas_without_supervisor > 0} />
          <Tile label="Suspended" value={t.suspended} note="History kept, no access" />
        </div>
      )}

      {adding && (
        <PopUp labelledBy="add-user-title" onClose={() => { setAdding(false); setReloadKey((k) => k + 1); }}>
          <AddUserPanel api={api} isSuper={isSuper} allowedStates={isSuper ? null : overview?.states.map((s) => s.id)} onClose={() => { setAdding(false); setReloadKey((k) => k + 1); }} onDone={done} />
        </PopUp>
      )}
      {openUser && (
        <PopUp key={openUser} labelledBy="user-panel-title" onClose={() => setOpenUser(null)}>
          <UserPanel api={api} userId={openUser} isSuper={isSuper} allowedStates={isSuper ? null : overview?.states.map((s) => s.id)}
            onClose={() => setOpenUser(null)} onDone={done} />
        </PopUp>
      )}
      {openMove && (
        <PopUp key={openMove} labelledBy="move-panel-title" onClose={() => setOpenMove(null)}>
          <MovePanel api={api} moveId={openMove} onClose={() => setOpenMove(null)} onDone={done} />
        </PopUp>
      )}

      <div className="rounded-xl border border-[#cddcd7] bg-white">
        <div role="tablist" aria-label="Directory views" className="flex flex-wrap gap-1 border-b border-[#cddcd7] px-4">
          {TABS.map(([id, text]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id}
              onClick={() => { setMessage(''); const next = new URLSearchParams(params); if (id === 'all') next.delete('tab'); else next.set('tab', id); setParams(next); }}
              className={`border-b-[3px] px-3 py-3 text-sm font-semibold ${tab === id ? 'border-[#087f73] text-[#087f73]' : 'border-transparent text-[#4d6660] hover:text-[#17322d]'}`}>
              {text}
              {id === 'pending' && t ? ` (${t.pending})` : ''}
              {id === 'moves' && moveCount ? ` (${moveCount})` : ''}
            </button>
          ))}
        </div>
        {tab === 'all' && <Directory key={`all-${stateView}`} stateView={stateView} api={api} isSuper={isSuper} states={overview?.states || []} reloadKey={reloadKey} onOpen={(id) => { setOpenMove(null); setAdding(false); setOpenUser(id); }} />}
        {tab === 'pending' && <Directory key={`pending-${stateView}`} stateView={stateView} api={api} isSuper={isSuper} states={overview?.states || []} reloadKey={reloadKey} pendingOnly onOpen={(id) => { setOpenMove(null); setOpenUser(id); }} />}
        {tab === 'lga' && (overview ? <ByLga overview={overview} showState={showStateFilter} stateView={stateView} onStateChange={setStateView} /> : <p className="p-4 text-sm text-[#4a6660]">Loading…</p>)}
        {tab === 'role' && (overview ? <ByRole overview={overview} showState={showStateFilter} stateView={stateView} onStateChange={setStateView} /> : <p className="p-4 text-sm text-[#4a6660]">Loading…</p>)}
        {tab === 'moves' && <Moves stateView={stateView} api={api} isSuper={isSuper} reloadKey={reloadKey} onOpen={(id) => { setOpenUser(null); setOpenMove(id); }} />}
      </div>
    </div>
  );
}
