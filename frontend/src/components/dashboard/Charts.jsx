import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';

const MUTED = '#4a6660';
const GRID = '#e6efec';
const LINE = '#087f73';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function monthLabel(month, withYear = false) {
  const [year, m] = month.split('-');
  const name = MONTHS[Number(m) - 1] ?? month;
  return withYear ? `${name} ${year}` : name;
}

function TrendTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="rounded-lg border border-[#cddcd7] bg-white px-3 py-2 text-xs shadow-md">
      <p className="font-semibold text-[#123f3a]">{monthLabel(row.month, true)}</p>
      <p className="mt-1 text-[#4d6660]">
        Average progress: <span className="font-semibold text-[#123f3a]">
          {row.accepted_progress == null ? 'no reports' : `${row.accepted_progress}%`}
        </span>
      </p>
      <p className="text-[#4d6660]">
        Activities: <span className="font-semibold text-[#123f3a]">{row.actions}</span>
      </p>
    </div>
  );
}

// One series: at the end of each month, the average accepted progress
// (validated or self-reported) of every activity that existed by then.
// An activity with no accepted report counts as 0%.
export function ProgressTrend({ data }) {
  const showYear = new Set(data.map((row) => row.month.slice(0, 4))).size > 1;
  return (
    <ResponsiveContainer width="100%" height={240}>
      <LineChart data={data} margin={{ top: 12, right: 16, bottom: 0, left: -12 }}>
        <CartesianGrid stroke={GRID} vertical={false} />
        <XAxis
          dataKey="month"
          tickFormatter={(m) => monthLabel(m, showYear && m.endsWith('-01'))}
          tick={{ fill: MUTED, fontSize: 12 }}
          tickLine={false}
          axisLine={{ stroke: GRID }}
          interval="preserveStartEnd"
        />
        <YAxis
          domain={[0, 100]}
          ticks={[0, 25, 50, 75, 100]}
          tickFormatter={(v) => `${v}%`}
          tick={{ fill: MUTED, fontSize: 12 }}
          tickLine={false}
          axisLine={false}
        />
        <Tooltip content={<TrendTooltip />} cursor={{ stroke: '#a9c2bb', strokeWidth: 1 }} />
        <Line
          type="monotone"
          dataKey="accepted_progress"
          stroke={LINE}
          strokeWidth={2}
          dot={{ r: 4, fill: LINE, stroke: '#fff', strokeWidth: 2 }}
          activeDot={{ r: 6, fill: LINE, stroke: '#fff', strokeWidth: 2 }}
          connectNulls
          isAnimationActive={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
