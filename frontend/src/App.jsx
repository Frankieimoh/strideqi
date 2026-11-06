import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from 'react';


import {
  ClipboardList,
  LayoutDashboard,
  MapPinned,
  UserRoundCheck,
} from 'lucide-react';

import Dashboard from './pages/Dashboard';
import Sidebar from './components/layout/Sidebar';
import Header from './components/layout/Header';
import AccountDropdown from './components/layout/AccountDropdown';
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
  facility_team_member: 'Facility CQI Team Member',
  me_officer: 'M&E Officer'
};

// ============================================
// HELPER FUNCTIONS
// ============================================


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
        <Header
          activePage={activePage}
          setMobileSidebarOpen={setMobileSidebarOpen}
          accountButtonRef={accountButtonRef}
          accountOpen={accountOpen}
          setAccountOpen={setAccountOpen}
          user={user}
          roleLabel={roleLabel}
        />
        {/* ===================================== */}
        {/* DASHBOARD AND PAGE CONTENT */}
        {/* ===================================== */}

        <main className="mx-auto w-full max-w-[1600px] px-4 py-6 md:px-8 md:py-8">

          {page === 'dashboard' && (
            <Dashboard
              user={user}
              roleLabel={roleLabel}
              locationLabel={getLocationLabel(primaryAssignment)}
              token={session.accessToken}
              onSessionExpired={handleLogout}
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
              roles={roles}
              currentUserId={user.id}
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
      <AccountDropdown
        accountOpen={accountOpen}
        accountDropdownRef={accountDropdownRef}
        menuPosition={menuPosition}
        user={user}
        roleLabel={roleLabel}
        roles={roles}
        locationLabel={getLocationLabel(primaryAssignment)}
        handleLogout={handleLogout}
      />

    </div>
  );
}
