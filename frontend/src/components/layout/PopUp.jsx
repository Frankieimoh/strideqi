import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

// A pop-up window over the page, the same kind the Root causes tab uses.
// A native <dialog> keeps keyboard focus inside, dims the page behind it
// and closes with Escape or a click on the dimmed page.
export default function PopUp({ onClose, labelledBy, className = 'w-[min(760px,95vw)]', children }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      aria-labelledby={labelledBy}
      className={`m-auto max-h-[92vh] max-w-none overflow-y-auto rounded-2xl border border-[#cddcd7] bg-white p-0 shadow-2xl backdrop:bg-[#0f3d36]/50 ${className}`}
    >
      {children}
    </dialog>
  );
}

// The round close button in the top corner of a pop-up.
export function CloseButton({ onClick }) {
  return (
    <button type="button" onClick={onClick} aria-label="Close" className="rounded-lg p-2 text-[#2e4a44] hover:bg-[#f3f8f6]">
      <X aria-hidden="true" className="h-5 w-5" />
    </button>
  );
}
