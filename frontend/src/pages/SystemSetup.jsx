import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApi } from '../lib/api.js';
import ChainsTab from '../components/setup/ChainsTab.jsx';
import RolesTab from '../components/setup/RolesTab.jsx';
import MeetingsTab from '../components/setup/MeetingsTab.jsx';
import { ui } from '../components/locations/shared.js';

const TABS = [['chains', 'Approval chains'], ['roles', 'Roles'], ['meetings', 'CQI meetings']];

// System setup: who reviews plans, in which order, and the roles people can
// be given. The Super Administrator manages everything; a State CQI
// Coordinator sets their own state's chain and sees the roles read only.
export default function SystemSetup({ token, onSessionExpired, isSuperAdmin = false }) {
  const api = useApi(token, onSessionExpired);
  const [params, setParams] = useSearchParams();
  const [message, setMessage] = useState('');
  const tab = TABS.some(([id]) => id === params.get('tab')) ? params.get('tab') : 'chains';

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-bold text-[#17322d]">System setup</h2>
        <p className="max-w-3xl text-sm text-[#4d6660]">
          {isSuperAdmin
            ? 'Who reviews CQI plans in each state, and what each role can do. Every change is recorded.'
            : 'Who reviews CQI plans in your state, and in which order. The roles are set by the Super Administrator; you can see them here. Every change is recorded.'}
        </p>
      </div>
      {message && (
        <div role="status" className="flex items-start justify-between gap-3 rounded-lg bg-[#e6f4f0] p-3 text-sm text-[#064b3e]">
          <span>{message}</span>
          <button type="button" onClick={() => setMessage('')} className="font-semibold underline-offset-2 hover:underline">Dismiss</button>
        </div>
      )}
      <div className={ui.card}>
        <div role="tablist" aria-label="System setup" className="flex flex-wrap gap-1 border-b border-[#cddcd7] px-4">
          {TABS.map(([id, text]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id}
              onClick={() => { setMessage(''); setParams({ tab: id }); }}
              className={`border-b-[3px] px-3 py-3 text-sm font-semibold ${tab === id ? 'border-[#087f73] text-[#087f73]' : 'border-transparent text-[#4d6660] hover:text-[#17322d]'}`}>
              {text}
            </button>
          ))}
        </div>
        {tab === 'chains' && <ChainsTab api={api} onDone={setMessage} />}
        {tab === 'roles' && <RolesTab api={api} onDone={setMessage} canManage={isSuperAdmin} />}
        {tab === 'meetings' && <MeetingsTab api={api} onDone={setMessage} />}
      </div>
    </div>
  );
}
