import { useState } from 'react';
import { Printer } from 'lucide-react';
import { downloadPlanPdf } from '../../lib/reportExport.js';

// "Print plan (PDF)": the plan filled in on the layout of the ECEWS paper CQI
// tool (requirements section 14). The server records each printout.
export default function PrintPlanButton({ api, plan }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function print() {
    setBusy(true);
    setError('');
    try {
      const data = await api(`/reports/plan/${plan.id}`);
      await downloadPlanPdf(data);
    } catch (err) {
      setError(err.message || 'The printout did not work.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <button type="button" onClick={print} disabled={busy}
        className="inline-flex items-center gap-1.5 rounded-lg border border-[#b4c9c3] bg-white px-3.5 py-2 text-sm font-semibold text-[#2e4a44] hover:bg-[#f3f8f6] disabled:opacity-60">
        <Printer aria-hidden="true" className="h-4 w-4" /> {busy ? 'Preparing…' : 'Print plan (PDF)'}
      </button>
    </div>
  );
}
