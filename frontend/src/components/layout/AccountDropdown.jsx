import { createPortal } from 'react-dom';
import { KeyRound, LogOut, MapPinned, ShieldCheck } from 'lucide-react';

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
              border border-[#dce9e4]
              bg-white p-2
              shadow-[0_18px_45px_rgba(18,63,58,0.18)]
            "
          >

            {/* ACCOUNT SUMMARY */}
            <div className="flex items-center gap-3 rounded-xl bg-[#f2f8f6] p-3">

              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#d9f3e8] font-bold text-[#087f73]">
                {getInitials(user.fullName)}
              </div>

              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-[#123f3a]">
                  {user.fullName || 'User'}
                </p>

                <p className="truncate text-xs text-[#65857e]">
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
                  <p className="text-xs text-[#65857e]">
                    Assigned role
                  </p>

                  <p className="text-sm font-semibold text-[#123f3a]">
                    {roleLabel}
                  </p>

                  {roles.length > 1 && (
                    <p className="mt-1 text-xs text-[#65857e]">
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
                  <p className="text-xs text-[#65857e]">
                    Geographic scope
                  </p>

                  <p className="text-sm font-semibold text-[#123f3a]">
                    {locationLabel}
                  </p>
                </div>
              </div>
            </div>

            {/* SIGN-IN DETAILS AND SIGN OUT */}
            <div className="border-t border-[#e6efeb] p-2">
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