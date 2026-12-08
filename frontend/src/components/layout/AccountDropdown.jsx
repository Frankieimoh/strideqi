import { useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Info, KeyRound, LogOut, MapPinned, ShieldCheck } from 'lucide-react';
import { BRAND } from '../../lib/brand.js';

function getInitials(name) {
  if (!name) return 'U';

  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');
}

export default function AccountDropdown({
  accountOpen,
  accountDropdownRef,
  menuPosition,
  user,
  roleLabel,
  roles,
  locationLabel,
  handleLogout,
  onOpenAccount
}) {
  const [aboutOpen, setAboutOpen] = useState(false);

    return accountOpen
    ? createPortal(
          <div
            ref={accountDropdownRef}
            role="group"
            aria-label="User account details"
            style={{
              position: 'fixed',
              top: menuPosition.top,
              right: menuPosition.right,
              width: menuPosition.width,
              zIndex: 9999
            }}
            className="
              max-h-[calc(100vh-24px)]
              overflow-y-auto
              rounded-2xl
              border border-[#cddcd7]
              bg-white p-2
              shadow-[0_18px_45px_rgba(18,63,58,0.18)]
            "
          >

            {/* ACCOUNT SUMMARY */}
            <div className="flex items-center gap-3 rounded-xl bg-[#f6f8f8] p-3">

              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#d9f3e8] font-bold text-[#087f73]">
                {getInitials(user.fullName)}
              </div>

              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-[#123f3a]">
                  {user.fullName || 'User'}
                </p>

                <p className="truncate text-xs text-[#4a6660]">
                  {user.email || ''}
                </p>
              </div>

            </div>

            {/* ROLE AND GEOGRAPHIC SCOPE */}
            <div className="space-y-4 px-3 py-4">

              <div className="flex items-start gap-3">

                <ShieldCheck
                  size={18}
                  className="mt-0.5 shrink-0 text-[#087f73]"
                />

                <div className="min-w-0">
                  <p className="text-xs text-[#4a6660]">
                    Assigned role
                  </p>

                  <p className="text-sm font-semibold text-[#123f3a]">
                    {roleLabel}
                  </p>

                  {roles.length > 1 && (
                    <p className="mt-1 text-xs text-[#4a6660]">
                      +{roles.length - 1} additional
                      assignment(s)
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-start gap-3">
                <MapPinned
                  size={18}
                  className="mt-0.5 shrink-0 text-[#087f73]"
                />

                <div className="min-w-0">
                  <p className="text-xs text-[#4a6660]">
                    Geographic scope
                  </p>

                  <p className="text-sm font-semibold text-[#123f3a]">
                    {locationLabel}
                  </p>
                </div>
              </div>
            </div>

            {/* SIGN-IN DETAILS AND SIGN OUT */}
            <div className="border-t border-[#cddcd7] p-2">
              <button
                type="button"
                onClick={onOpenAccount}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-[#123f3a] hover:bg-[#f3f7f6]"
              >
                <KeyRound size={18} />
                Email and password
              </button>
              <button
                type="button"
                onClick={() => setAboutOpen((open) => !open)}
                aria-expanded={aboutOpen}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-[#123f3a] hover:bg-[#f3f7f6]"
              >
                <Info size={18} />
                <span className="flex-1">About {BRAND.name}</span>
                <ChevronDown size={16} className={aboutOpen ? 'rotate-180 transition' : 'transition'} aria-hidden="true" />
              </button>
              {aboutOpen && (
                <div className="mx-3 mb-2 rounded-lg bg-[#f6f8f8] px-3 py-3 text-xs leading-5 text-[#4a6660]">
                  <p className="text-sm font-bold text-[#123f3a]">{BRAND.name} v{BRAND.version}</p>
                  <p>{BRAND.fullName}</p>
                  <p className="mt-1">
                    Developed by <strong className="font-semibold text-[#123f3a]">{BRAND.developedBy}</strong> · © {BRAND.year}
                  </p>
                </div>
              )}
              <button
                type="button"
                onClick={handleLogout}
                className="
                  flex w-full items-center
                  gap-3 rounded-lg
                  px-3 py-2.5
                  text-left text-sm
                  font-semibold text-red-700
                  hover:bg-red-50
                "
              >
                <LogOut size={18} />
                Sign Out
              </button>
            </div>
          </div>,
          document.body
        )
    : null;
}