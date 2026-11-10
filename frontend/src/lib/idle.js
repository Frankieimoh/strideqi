import { useCallback, useEffect, useRef, useState } from 'react';

// Signing out a tab left open with nobody using it (agreed 10 November 2026),
// for shared facility computers. Mouse, keyboard, touch and scrolling count
// as use, in any tab of the app. A warning shows shortly before; after the
// limit the person is signed out. Set VITE_IDLE_MINUTES in frontend/.env to
// change the limit (default 30).

const KEY = 'ecews_bridge_cqi_last_activity';
const EVENTS = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'wheel', 'scroll'];
const CHECK_MS = 5000;
const WRITE_EVERY_MS = 10000;

export function idleLimitMs() {
  const minutes = Number(import.meta.env.VITE_IDLE_MINUTES);
  return (Number.isFinite(minutes) && minutes > 0 ? minutes : 30) * 60 * 1000;
}

// Only the time of the last activity is shared between tabs: never anything about the session.
const readShared = () => {
  try { return Number(localStorage.getItem(KEY)) || 0; } catch { return 0; }
};
const writeShared = (time) => {
  try { localStorage.setItem(KEY, String(time)); } catch { /* storage unavailable */ }
};

/**
 * Watches for activity while signed in. Returns how many seconds are left
 * once the warning is due (otherwise null), and stayActive() for the
 * warning's button. Calls onTimeout once when the limit passes.
 */
export function useIdleSignOut({ active, onTimeout }) {
  const limit = idleLimitMs();
  const warnBefore = Math.min(2 * 60 * 1000, limit / 2);
  const last = useRef(0);
  const lastWrite = useRef(0);
  const [secondsLeft, setSecondsLeft] = useState(null);

  const stayActive = useCallback(() => {
    const now = Date.now();
    last.current = now;
    lastWrite.current = now;
    writeShared(now);
    setSecondsLeft(null);
  }, []);

  useEffect(() => {
    if (!active) return undefined;
    const start = Date.now();
    last.current = start;
    lastWrite.current = start;
    writeShared(start);

    const onActivity = () => {
      const now = Date.now();
      last.current = now;
      if (now - lastWrite.current >= WRITE_EVERY_MS) {
        lastWrite.current = now;
        writeShared(now);
      }
    };
    EVENTS.forEach((name) => window.addEventListener(name, onActivity, { passive: true, capture: true }));

    let fired = false;
    const timer = setInterval(() => {
      const latest = Math.max(last.current, readShared());
      const left = limit - (Date.now() - latest);
      if (left <= 0) {
        if (!fired) {
          fired = true;
          setSecondsLeft(null);
          onTimeout();
        }
        return;
      }
      setSecondsLeft(left <= warnBefore ? Math.ceil(left / 1000) : null);
    }, CHECK_MS);

    return () => {
      clearInterval(timer);
      EVENTS.forEach((name) => window.removeEventListener(name, onActivity, { capture: true }));
      setSecondsLeft(null);
    };
  }, [active, limit, warnBefore, onTimeout]);

  return { secondsLeft, stayActive, limitMinutes: Math.round(limit / 60000) };
}
