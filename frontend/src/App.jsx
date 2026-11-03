import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from 'react';

import { createPortal } from 'react-dom';

import {
  Bell,
  ChevronDown,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  MapPinned,
  Menu,
  ShieldCheck,
  UserRoundCheck,
} from 'lucide-react';

import Dashboard from './pages/Dashboard';
import Sidebar from './components/layout/Sidebar';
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
      <Sidebar
        navigation={navigation}
        activePage={activePage}
        sidebarCollapsed={sidebarCollapsed}
        setSidebarCollapsed={setSidebarCollapsed}
        mobileSidebarOpen={mobileSidebarOpen}
        setMobileSidebarOpen={setMobileSidebarOpen}
        navigateTo={navigateTo}
      />

      {/* ===================================== */}      {/* MAIN APPLICATION */}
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
            <Dashboard
              user={user}
              roleLabel={roleLabel}
              locationLabel={getLocationLabel(primaryAssignment)}
            />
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
