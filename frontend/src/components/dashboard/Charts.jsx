import {
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';

const INK = '#123f3a';
const MUTED = '#65857e';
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
    <div className="rounded-lg border border-[#dce9e4] bg-white px-3 py-2 text-xs shadow-md">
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

function StatusTooltip({ active, payload, total }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="rounded-lg border border-[#dce9e4] bg-white px-3 py-2 text-xs shadow-md">
      <p className="font-semibold text-[#123f3a]">{row.label}</p>
      <p className="text-[#4d6660]">{row.plans} of {total} plans</p>
    </div>
  );
}

// Plan status donut. The legend beside it carries the labels and counts,
// so colour is never the only way to tell the parts apart.
export function StatusDonut({ data }) {
  const total = data.reduce((sum, row) => sum + row.plans, 0);
  return (
    <div className="relative h-[180px] w-[180px] shrink-0">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey="plans"
            nameKey="label"
            innerRadius={56}
            outerRadius={84}
            paddingAngle={data.length > 1 ? 2 : 0}
            stroke="#fff"
            strokeWidth={2}
            isAnimationActive={false}
          >
            {data.map((row) => <Cell key={row.key} fill={row.color} />)}
          </Pie>
          <Tooltip content={<StatusTooltip total={total} />} />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-bold" style={{ color: INK }}>{total}</span>
        <span className="text-xs text-[#65857e]">plans</span>
      </div>
    </div>
  );
}
