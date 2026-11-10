import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { useApi } from '../../lib/api.js';

// The bell in the header: in-app notifications for the signed-in person.
// The number of unread ones is checked every minute while the tab is in use;
// the list itself loads when the bell is opened.
const CHECK_EVERY_MS = 60 * 1000;

function timeAgo(value) {
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
  return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function NotificationBell({ token, onUnauthorized, navigateTo }) {
  const api = useApi(token, onUnauthorized);
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const wrapRef = useRef(null);
  const buttonRef = useRef(null);

  const refreshCount = useCallback(async () => {
    try {
      const data = await api('/notifications/unread-count');
      setUnread(data.unread);
    } catch {
      // A missed check is retried at the next one.
    }
  }, [api]);

  // Unread count now, then every minute while the page is visible.
  useEffect(() => {
    let timer = null;
    const tick = () => { if (document.visibilityState === 'visible') refreshCount(); };
    Promise.resolve().then(tick);
    timer = setInterval(tick, CHECK_EVERY_MS);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [refreshCount]);

  // The list, each time the bell is opened.
  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    api('/notifications?limit=30')
      .then((data) => { if (active) { setItems(data.notifications); setUnread(data.unread); setError(''); } })
      .catch((err) => { if (active) setError(err.message || 'Notifications could not be loaded.'); });
    return () => { active = false; };
  }, [open, api]);

  // Close on a click outside or on Escape.
  useEffect(() => {
    if (!open) return undefined;
    const onClick = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') { setOpen(false); buttonRef.current?.focus(); } };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onClick); document.removeEventListener('keydown', onKey); };
  }, [open]);

  async function openItem(item) {
    setOpen(false);
    if (!item.read_at) {
      setItems((list) => list?.map((n) => (n.id === item.id ? { ...n, read_at: new Date().toISOString() } : n)));
      try {
        const data = await api(`/notifications/${item.id}/read`, { method: 'POST' });
        setUnread(data.unread);
      } catch {
        setUnread((n) => Math.max(0, n - 1));
      }
    }
    if (item.link_path) navigateTo(item.link_path);
  }

  async function markAll() {
    try {
      await api('/notifications/read-all', { method: 'POST' });
      setUnread(0);
      setItems((list) => list?.map((n) => (n.read_at ? n : { ...n, read_at: new Date().toISOString() })));
    } catch (err) {
      setError(err.message || 'Could not mark them as read.');
    }
  }

  const label = unread ? `Notifications, ${unread} unread` : 'Notifications';

  return (
    <div ref={wrapRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
        className="relative flex h-10 w-10 items-center justify-center rounded-xl text-[#4a6660] transition hover:bg-[#eaf5f0] hover:text-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/30"
      >
        <Bell size={20} aria-hidden="true" />
        {unread > 0 && (
          <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#b42318] px-1 text-[11px] font-bold leading-none text-white ring-2 ring-white">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="fixed inset-x-3 top-20 z-50 overflow-hidden sm:absolute sm:inset-x-auto sm:right-0 sm:top-12 sm:w-[380px] rounded-xl border border-[#cddcd7] bg-white shadow-lg"
        >
          <div className="flex items-center justify-between border-b border-[#e0e9e6] px-4 py-3">
            <p className="font-semibold text-[#123f3a]">Notifications</p>
            {unread > 0 && (
              <button type="button" onClick={markAll}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-[#087f73] hover:bg-[#eaf5f0]">
                <CheckCheck size={14} aria-hidden="true" /> Mark all as read
              </button>
            )}
          </div>

          <div className="max-h-[70vh] overflow-y-auto">
            {error && <p role="alert" className="px-4 py-3 text-sm text-[#8f2b1c]">{error}</p>}
            {!error && items === null && <p className="px-4 py-6 text-sm text-[#4a6660]">Loading…</p>}
            {!error && items?.length === 0 && (
              <p className="px-4 py-6 text-sm text-[#4a6660]">No notifications yet. Plans to review, returned work and replies will show here.</p>
            )}
            {items?.length > 0 && (
              <ul className="divide-y divide-[#e0e9e6]">
                {items.map((n) => (
                  <li key={n.id}>
                    <button type="button" onClick={() => openItem(n)}
                      className={`flex w-full gap-3 px-4 py-3 text-left transition hover:bg-[#f6f8f8] ${n.read_at ? '' : 'bg-[#f2faf7]'}`}>
                      <span aria-hidden="true" className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read_at ? 'bg-transparent' : 'bg-[#087f73]'}`} />
                      <span className="min-w-0 flex-1">
                        <span className={`block text-sm ${n.read_at ? 'text-[#2e4a44]' : 'font-semibold text-[#123f3a]'}`}>
                          {n.title}{!n.read_at && <span className="sr-only"> (unread)</span>}
                        </span>
                        <span className="mt-0.5 block text-xs leading-5 text-[#4a6660]">{n.body}</span>
                        <span className="mt-1 block text-[11px] text-[#5f7a74]">{timeAgo(n.created_at)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
