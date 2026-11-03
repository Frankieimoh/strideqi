import { Activity, HeartPulse, UserRound } from 'lucide-react';

export default function Dashboard({
  user,
  roleLabel,
  locationLabel
}) {
  return (
    <div className="space-y-6">
      {/* WELCOME PANEL */}
      <div className="rounded-2xl border border-[#dce9e4] bg-white p-6 shadow-sm md:p-8">
        <div className="flex flex-col justify-between gap-5 md:flex-row md:items-center">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-[0.14em] text-[#087f73]">
              Healthcare Quality Improvement
            </p>

            <h3 className="text-2xl font-bold text-[#123f3a] md:text-3xl">
              Welcome, {user.fullName || 'User'}
            </h3>

            <p className="mt-3 max-w-2xl text-sm leading-6 text-[#65857e]">
              Manage continuous quality improvement
              activities, review facility information
              and monitor CQI plans from one
              central platform.
            </p>
          </div>

          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-[#d9f3e8]">
            <HeartPulse size={32} className="text-[#087f73]" />
          </div>
        </div>
      </div>

      {/* USER ACCESS INFORMATION */}
      <div className="rounded-2xl border border-[#dce9e4] bg-white p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-[#eaf5f0] p-3 text-[#087f73]">
            <UserRound size={20} />
          </div>

          <div>
            <h4 className="font-semibold text-[#123f3a]">
              Your Access
            </h4>

            <p className="mt-1 text-sm text-[#65857e]">
              {roleLabel} {'\u00B7'} {locationLabel}
            </p>
          </div>
        </div>
      </div>

      {/* RESERVED DASHBOARD SPACE */}
      <div className="rounded-2xl border border-dashed border-[#c6ddd4] bg-white/60 p-6 md:p-8">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-[#d9f3e8] p-3 text-[#087f73]">
            <Activity size={22} />
          </div>

          <div>
            <h4 className="text-lg font-semibold text-[#123f3a]">
              CQI Performance Dashboard
            </h4>

            <p className="mt-2 max-w-2xl text-sm leading-6 text-[#65857e]">
              This area is reserved for live CQI
              performance indicators, plan status,
              approval summaries, improvement trends
              and recent activities.
            </p>

            <p className="mt-3 text-xs text-[#087f73]">
              Dashboard analytics will be connected
              to verified backend data.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
