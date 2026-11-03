import {
  Activity,
  ChevronLeft,
  ChevronRight,
  HeartPulse,
  X
} from 'lucide-react';

export default function Sidebar({
  navigation,
  activePage,
  sidebarCollapsed,
  setSidebarCollapsed,
  mobileSidebarOpen,
  setMobileSidebarOpen,
  navigateTo
}) {
  return (
<aside
        className={`
          fixed inset-y-0 left-0 z-50
          flex w-64 flex-col
          bg-[#123f3a] text-white
          transition-all duration-300
          ${
            sidebarCollapsed
              ? 'lg:w-20'
              : 'lg:w-64'
          }
          ${
            mobileSidebarOpen
              ? 'translate-x-0'
              : '-translate-x-full lg:translate-x-0'
          }
        `}
      >

        {/* SIDEBAR BRAND */}
        <div className="flex h-20 items-center justify-between border-b border-white/10 px-4">

          <div className="flex min-w-0 items-center gap-3">

            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#087f73]">
              <HeartPulse size={24} />
            </div>

            <div
              className={
                sidebarCollapsed
                  ? 'min-w-0 lg:hidden'
                  : 'min-w-0'
              }
            >
              <h1 className="truncate text-base font-bold">
                ECEWS Bridge
              </h1>

              <p className="text-xs text-[#b6dcd2]">
                CQI Management System
              </p>
            </div>

          </div>

          <button
            type="button"
            aria-label="Close sidebar"
            onClick={() =>
              setMobileSidebarOpen(false)
            }
            className="rounded-lg p-2 hover:bg-white/10 lg:hidden"
          >
            <X size={20} />
          </button>

        </div>

        {/* SIDEBAR NAVIGATION */}
        <div className="flex-1 overflow-y-auto px-3 py-6">

          <p
            className={`
              mb-3 px-3 text-[11px]
              font-semibold uppercase
              tracking-[0.16em]
              text-[#9dc9bd]
              ${
                sidebarCollapsed
                  ? 'lg:hidden'
                  : ''
              }
            `}
          >
            Main Menu
          </p>

          <nav
            className="space-y-1.5"
            aria-label="Main navigation"
          >
            {navigation.map((item) => {
              const Icon = item.icon;

              const selected =
                activePage.id === item.id;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() =>
                    navigateTo(item.id)
                  }
                  title={
                    sidebarCollapsed
                      ? item.label
                      : undefined
                  }
                  aria-current={
                    selected
                      ? 'page'
                      : undefined
                  }
                  className={`
                    flex w-full items-center
                    gap-3 rounded-xl
                    px-3 py-3 text-left
                    transition-colors
                    ${
                      selected
                        ? 'bg-[#087f73] font-semibold text-white shadow-sm'
                        : 'text-[#d5eae5] hover:bg-white/10 hover:text-white'
                    }
                    ${
                      sidebarCollapsed
                        ? 'lg:justify-center'
                        : ''
                    }
                  `}
                >
                  <Icon
                    size={20}
                    className="shrink-0"
                  />

                  <span
                    className={`
                      text-sm
                      ${
                        sidebarCollapsed
                          ? 'lg:hidden'
                          : ''
                      }
                    `}
                  >
                    {item.label}
                  </span>
                </button>
              );
            })}
          </nav>

          {/* QUALITY IMPROVEMENT MESSAGE */}
          <div
            className={`
              mt-9 rounded-2xl
              border border-white/10
              bg-white/5 p-4
              ${
                sidebarCollapsed
                  ? 'lg:hidden'
                  : ''
              }
            `}
          >
            <div className="mb-2 flex items-center gap-2 text-[#b6dcd2]">
              <Activity size={17} />

              <span className="text-xs font-semibold">
                Quality Improvement
              </span>
            </div>

            <p className="text-xs leading-5 text-[#d5eae5]">
              Supporting continuous improvement in
              healthcare service delivery.
            </p>
          </div>

        </div>

        {/* SIDEBAR COLLAPSE BUTTON */}
        <div className="border-t border-white/10 p-3">
          <button
            type="button"
            onClick={() =>
              setSidebarCollapsed(
                (value) => !value
              )
            }
            className="hidden w-full items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm text-[#d5eae5] hover:bg-white/10 lg:flex"
            aria-label={
              sidebarCollapsed
                ? 'Expand sidebar'
                : 'Collapse sidebar'
            }
          >
            {sidebarCollapsed ? (
              <ChevronRight size={19} />
            ) : (
              <>
                <ChevronLeft size={19} />
                Collapse sidebar
              </>
            )}
          </button>
        </div>

      </aside>
  );
}