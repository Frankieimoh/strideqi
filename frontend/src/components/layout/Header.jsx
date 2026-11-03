import { Bell, ChevronDown, Menu } from 'lucide-react';

function getInitials(name) {
  if (!name) return 'U';

  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');
}

export default function Header({
  activePage,
  setMobileSidebarOpen,
  accountButtonRef,
  accountOpen,
  setAccountOpen,
  user,
  roleLabel
}) {
  return (
<header className="sticky top-0 z-30 border-b border-[#dce9e4] bg-white">
          <div className="flex h-20 items-center justify-between gap-3 px-4 md:px-8">

            {/* HEADER LEFT */}
            <div className="flex min-w-0 items-center gap-3">

              <button
                type="button"
                aria-label="Open navigation"
                onClick={() =>
                  setMobileSidebarOpen(true)
                }
                className="rounded-xl p-2 text-[#123f3a] hover:bg-[#eaf5f0] lg:hidden"
              >
                <Menu size={23} />
              </button>

              <div className="min-w-0">
                <h2 className="truncate text-lg font-bold text-[#123f3a] md:text-xl">
                  {activePage.label}
                </h2>

                <p className="hidden text-xs text-[#65857e] sm:block">
                  Continuous Quality Improvement
                  Management System
                </p>
              </div>

            </div>

            {/* HEADER RIGHT */}
            <div className="flex shrink-0 items-center gap-3">

              {/* NOTIFICATION PLACEHOLDER */}
              <span
                title="Notifications will be available here"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-[#65857e]"
              >
                <Bell size={20} />
              </span>

              {/* ACCOUNT BUTTON */}
              <button
                ref={accountButtonRef}
                type="button"
                aria-label="Open user account menu"
                aria-expanded={accountOpen}
                aria-haspopup="true"
                onClick={() =>
                  setAccountOpen(
                    (value) => !value
                  )
                }
                className="
                  flex shrink-0 items-center
                  gap-3 rounded-xl
                  border border-[#dce9e4]
                  bg-white px-3 py-1.5
                  text-left transition-colors
                  hover:border-[#087f73]
                  hover:bg-[#f2f8f6]
                  w-auto sm:w-[300px]
                "
              >

                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#d9f3e8] text-sm font-bold text-[#087f73]">
                  {getInitials(user.fullName)}
                </div>

                <div className="hidden min-w-0 flex-1 text-left sm:block">

                  <p className="truncate text-sm font-semibold text-[#123f3a]">
                    {user.fullName || 'User'}
                  </p>

                  <p className="truncate text-xs text-[#65857e]">
                    {roleLabel}
                  </p>

                </div>

                <ChevronDown
                  size={16}
                  className={`
                    ml-auto hidden shrink-0
                    text-[#65857e]
                    transition-transform sm:block
                    ${
                      accountOpen
                        ? 'rotate-180'
                        : ''
                    }
                  `}
                />

              </button>

            </div>

          </div>
        </header>
  );
}