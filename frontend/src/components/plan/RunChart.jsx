import { TrendingUp } from 'lucide-react';
import { runChartData, runChartSummary, runChartSvg, shiftText, SHIFT_RUN } from '../../lib/runChart.js';

// The run chart for one objective (board 16). Used on the Results tab and the
// plan Overview; the printed plan draws the same SVG.
export default function RunChart({ objective, compact = false }) {
  const data = runChartData(objective);
  if (data.points.length < 2) return null;
  const shift = shiftText(data);
  // The SVG string is built from numbers and escaped labels only (lib/runChart.js).
  const svg = runChartSvg(data, compact ? { width: 560, height: 160 } : undefined);
  return (
    <figure className="max-w-3xl rounded-lg border border-[#e3ece9] bg-[#fbfdfc] p-2">
      <div role="img" aria-label={`Run chart: ${runChartSummary(data)}`}
        className="[&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
      <figcaption className="space-y-1 px-1 pt-1 text-xs text-[#4a6660]">
        <p>
          Solid dots are verified by M&E; hollow dots are waiting. The median line uses verified numbers only
          {data.median == null ? ' and appears once 3 are verified.' : '.'}
        </p>
        {shift ? (
          <p role="note" className="flex items-start gap-1.5 rounded-md bg-[#e6f4f0] px-2 py-1.5 text-sm font-semibold text-[#064b3e]">
            <TrendingUp aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" /> {shift}
          </p>
        ) : data.median != null && !compact && (
          <p>No shift yet: a shift is {SHIFT_RUN} verified points in a row on one side of the median.</p>
        )}
      </figcaption>
    </figure>
  );
}
