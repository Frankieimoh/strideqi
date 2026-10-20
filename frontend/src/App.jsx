import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from 'react';

import { createPortal } from 'react-dom';

import {
  Activity,
  Bell,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  HeartPulse,
  LayoutDashboard,
  LogOut,
  MapPinned,
  Menu,
  ShieldCheck,
  UserRound,
  UserRoundCheck,
  X
} from 'lucide-react';

import Login from './pages/Login';
import Register from './pages/Register';
import Geography from './pages/Geography';
import CQIPlans from './pages/CQIPlans';
import Registrations from './pages/Registrations';

// ============================================
// ROLE LABELS
// ============================================

const ROLE_LABELS = {
  national_admin: 'National Administrator',
  gon_administrator: 'GON Administrator',
  state_admin: 'State Administrator',
  state_coordinator: 'State CQI Coordinator',
  lga_supervisor: 'LGA CQI Supervisor',
  facility_focal: 'Facility CQI Focal Person',
  me_officer: 'M&E Officer'
};

// ============================================
// HELPER FUNCTIONS
// ============================================

function getInitials(name = '') {
  const words = String(name)
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (!words.length) return 'U';

  return words
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join('');
}

function getLocationLabel(assignment) {
  if (!assignment) {
    return 'No geographic assignment';
  }

  if (assignment.scopeType === 'national') {
    return 'National coverage';
  }

  if (assignment.facilityName) {
    return [
      assignment.facilityName,
      assignment.lgaName,
      assignment.stateName
    ]
      .filter(Boolean)
      .join(', ');
  }

  if (assignment.lgaName) {
    return [
      assignment.lgaName,
      assignment.stateName
    ]
      .filter(Boolean)
      .join(', ');
  }

  if (assignment.stateName) {
    return assignment.stateName;
  }

  return 'Geographic assignment recorded';
}

// ============================================
// MAIN APPLICATION
// ============================================

export default function App() {
  const [session, setSession] = useState(null);
  const [authPage, setAuthPage] = useState('login');
  const [page, setPage] = useState('dashboard');

  const [sidebarCollapsed, setSidebarCollapsed] =
    useState(false);

  const [mobileSidebarOpen, setMobileSidebarOpen] =
    useState(false);

  const [accountOpen, setAccountOpen] =
    useState(false);

  const [menuPosition, setMenuPosition] = useState({
    top: 0,
    right: 12,
    width: 300
  });

  const accountButtonRef = useRef(null);
  const accountDropdownRef = useRef(null);

  // ============================================
  // LOGOUT
  // ============================================

  const handleLogout = useCallback(() => {
    setSession(null);
    setPage('dashboard');
    setAccountOpen(false);
    setMobileSidebarOpen(false);
  }, []);

  // ============================================
  // ACCOUNT DROPDOWN POSITIONING
  // ============================================

  const updateMenuPosition = useCallback(() => {
    if (!accountButtonRef.current) return;

    const rect =
      accountButtonRef.current.getBoundingClientRect();

    const viewportWidth = window.innerWidth;
    const margin = 12;

    // Desktop dropdown matches the account button.
    // Mobile dropdown has more room for account details.
    const width =
      viewportWidth >= 640
        ? rect.width
        : Math.min(300, viewportWidth - margin * 2);

    const right = Math.max(
      margin,
      viewportWidth - rect.right
    );

    setMenuPosition({
      top: rect.bottom + 8,
      right,
      width
    });
  }, []);

  useLayoutEffect(() => {
    if (!accountOpen) return;

    updateMenuPosition();

    window.addEventListener(
      'resize',
      updateMenuPosition
    );

    window.addEventListener(
      'scroll',
      updateMenuPosition,
      true
    );

    return () => {
      window.removeEventListener(
        'resize',
        updateMenuPosition
      );

      window.removeEventListener(
        'scroll',
        updateMenuPosition,
        true
      );
    };
  }, [accountOpen, updateMenuPosition]);

  // ============================================
  // CLOSE ACCOUNT MENU
  // ============================================

  useEffect(() => {
    if (!accountOpen) return;

    function handleOutsideClick(event) {
      const insideButton =
        accountButtonRef.current?.contains(
          event.target
        );

      const insideDropdown =
        accountDropdownRef.current?.contains(
          event.target
        );

      if (!insideButton && !insideDropdown) {
        setAccountOpen(false);
      }
    }

    function handleEscape(event) {
      if (event.key === 'Escape') {
        setAccountOpen(false);
        accountButtonRef.current?.focus();
      }
    }

    document.addEventListener(
      'pointerdown',
      handleOutsideClick
    );

    document.addEventListener(
      'keydown',
      handleEscape
    );

    return () => {
      document.removeEventListener(
        'pointerdown',
        handleOutsideClick
      );

      document.removeEventListener(
        'keydown',
        handleEscape
      );
    };
  }, [accountOpen]);

  // ============================================
  // LOGIN SCREEN
  // ============================================

  if (!session) {
    if (authPage === 'register') {
      return (
        <Register onBackToLogin={() => setAuthPage('login')} />
      );
    }

    return (
      <Login
        onLogin={(data) => {
          setSession(data);
          setAuthPage('login');
        }}
        onCreateAccount={() => setAuthPage('register')}
      />
    );
  }

  // ============================================
  // AUTHENTICATED USER
  // ============================================

  const user = session.user || {};

  const roles = Array.isArray(user.roles)
    ? user.roles
    : [];

  const isNationalAdmin = roles.some(
    (assignment) =>
      assignment.roleCode === 'national_admin' &&
      assignment.scopeType === 'national'
  );

  const isStateAdmin = roles.some(
    (assignment) =>
      assignment.roleCode === 'state_admin' &&
      assignment.scopeType === 'state'
  );

  const canReviewRegistrations =
    isNationalAdmin || isStateAdmin;

  const primaryAssignment = roles[0];

  const roleLabel = primaryAssignment
    ? ROLE_LABELS[primaryAssignment.roleCode] ||
      primaryAssignment.roleCode
    : 'Role not assigned';

  // ============================================
  // LEFT SIDEBAR NAVIGATION
  // ============================================

  const navigation = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: LayoutDashboard
    },
    {
      id: 'geography',
      label: 'Geography',
      icon: MapPinned
    },
    {
      id: 'cqi',
      label: 'CQI Plans',
      icon: ClipboardList
    },
    ...(canReviewRegistrations
      ? [
          {
            id: 'registrations',
            label: 'User Registrations',
            icon: UserRoundCheck
          }
        ]
      : [])
  ];

  const activePage =
    navigation.find(
      (item) => item.id === page
    ) || navigation[0];

  function navigateTo(pageId) {
    setPage(pageId);
    setMobileSidebarOpen(false);
    setAccountOpen(false);
  }

  // ============================================
  // APPLICATION INTERFACE
  // ============================================

  return (
    <div className="min-h-screen bg-[#f2f8f6] text-[#123f3a]">

      {/* MOBILE SIDEBAR BACKDROP */}
      {mobileSidebarOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={() =>
            setMobileSidebarOpen(false)
          }
          className="fixed inset-0 z-40 bg-[#0b2f2b]/60 lg:hidden"
        />
      )}

      {/* ===================================== */}
      {/* LEFT SIDEBAR */}
      {/* ===================================== */}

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

      {/* ===================================== */}
      {/* MAIN APPLICATION */}
      {/* ===================================== */}

      <div
        className={`
          min-h-screen
          transition-all duration-300
          ${
            sidebarCollapsed
              ? 'lg:pl-20'
              : 'lg:pl-64'
          }
        `}
      >

        {/* TOP HEADER */}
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

        {/* ===================================== */}
        {/* DASHBOARD AND PAGE CONTENT */}
        {/* ===================================== */}

        <main className="mx-auto w-full max-w-[1600px] px-4 py-6 md:px-8 md:py-8">

          {page === 'dashboard' && (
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
                    <HeartPulse
                      size={32}
                      className="text-[#087f73]"
                    />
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
                      {roleLabel} ·{' '}
                      {getLocationLabel(primaryAssignment)}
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
          )}

          {/* GEOGRAPHY PAGE */}
          {page === 'geography' && (
            <Geography
              token={session.accessToken}
              onSessionExpired={handleLogout}
            />
          )}

          {/* CQI PLANS PAGE */}
          {page === 'cqi' && (
            <CQIPlans
              token={session.accessToken}
              onSessionExpired={handleLogout}
            />
          )}

          {/* USER REGISTRATIONS PAGE */}
          {page === 'registrations' &&
            canReviewRegistrations && (
              <Registrations
                token={session.accessToken}
                onSessionExpired={handleLogout}
              />
            )}

        </main>

      </div>

      {/* ===================================== */}
      {/* ACCOUNT DROPDOWN PORTAL */}
      {/* ===================================== */}

      {accountOpen &&
        createPortal(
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
                    {getLocationLabel(primaryAssignment)}
                  </p>
                </div>

              </div>

            </div>

            {/* SIGN OUT */}
            <div className="border-t border-[#e6efeb] p-2">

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
        )}

    </div>
  );
}
