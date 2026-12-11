import {
  lazy,
  Suspense,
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
  LayoutTemplate,
  Lightbulb,
  ShieldCheck,
  FileBarChart,
  UserRoundCheck,
  Settings2,
} from 'lucide-react';

// The dashboard brings in the chart library, so it loads only when opened.
const Dashboard = lazy(() => import('./pages/Dashboard'));
// System setup (Super Administrator; State CQI Coordinators for their own state's chain): approval chains and roles.
const SystemSetup = lazy(() => import('./pages/SystemSetup'));
import Sidebar from './components/layout/Sidebar';
import Header from './components/layout/Header';
import AccountDropdown from './components/layout/AccountDropdown';
import Login from './pages/Login';
import Register from './pages/Register';
import Locations from './pages/Locations';
import CQIPlans from './pages/CQIPlans';
import PlansList from './pages/PlansList';
import NewPlan from './pages/NewPlan';
import Templates from './pages/Templates';
import Recommendations from './pages/Recommendations';
import Verification from './pages/Verification';
import Reports from './pages/Reports';
import { PLAN_TABS } from './lib/planStatus.js';
import Users from './pages/Users';
import Account from './pages/Account';
import { apiRequest, refreshAccessToken, sessionCall, setRefreshHandler } from './lib/api.js';
import { applyRoleCatalog, givesRoles, setsChain } from './lib/roles.js';
import { useIdleSignOut } from './lib/idle.js';
import { Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';

// Opens one plan by its reference and tab, e.g. /plans/CQI-AK-2026-00006/review.
// The key makes the page start fresh when moving from one plan to another, while
// switching tabs keeps the loaded plan.
function PlanRoute(props) {
  const { reference, '*': rest = '' } = useParams();
  const tab = rest.split('/')[0];
  if (!PLAN_TABS.includes(tab)) {
    return <Navigate to={`/plans/${encodeURIComponent(reference)}/overview`} replace />;
  }
  return <CQIPlans key={reference} {...props} openReference={reference} tab={tab} />;
}

// ============================================
// ROLE LABELS
// ============================================

const ROLE_LABELS = {
  super_admin: 'Super Administrator',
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
  const [sessionChecking, setSessionChecking] = useState(true);
  const [sessionError, setSessionError] = useState(false);
  const [verificationAttempt, setVerificationAttempt] = useState(0);
  const [loginNotice, setLoginNotice] = useState('');

  // The sign-in session lives in an HttpOnly cookie the page cannot read.
  // The access token is held only here, in memory, and renewed from the
  // cookie before it runs out. Nothing about the session is kept in browser
  // storage.
  useEffect(() => {
    let active = true;

    async function restoreSession() {
      setSessionError(false);
      // Older versions kept the token in sessionStorage; remove any copy left behind.
      try { sessionStorage.removeItem('ecews_bridge_cqi_session'); } catch { /* storage unavailable */ }

      try {
        const data = await sessionCall('/auth/refresh');
        if (active && data?.accessToken && data?.user) setSession(data);
      } catch (error) {
        // 401: not signed in, or the session ended. Anything else: the server could not be reached.
        if (active && error?.status !== 401 && error?.status !== 403) {
          console.error('Session restoration failed:', error);
          setSessionError(true);
        }
      } finally {
        if (active) setSessionChecking(false);
      }
    }

    restoreSession();

    return () => {
      active = false;
    };
  }, [verificationAttempt]);

  // How a renewed access token is stored: API calls that get 401 use this,
  // and so does the timer below.
  useEffect(() => {
    setRefreshHandler(async () => {
      try {
        const data = await sessionCall('/auth/refresh');
        setSession((current) => (current ? { ...current, ...data } : current));
        return data.accessToken;
      } catch {
        return null;
      }
    });
    return () => setRefreshHandler(null);
  }, []);

  // Renew the access token a minute before it runs out.
  const sessionToken = session?.accessToken;
  const sessionSeconds = session?.expiresIn;
  useEffect(() => {
    if (!sessionToken) return undefined;
    const wait = Math.max(30, (Number(sessionSeconds) || 900) - 60) * 1000;
    const timer = setTimeout(async () => {
      const fresh = await refreshAccessToken();
      if (!fresh) {
        setLoginNotice('Your session has ended. Please sign in again.');
        setSession(null);
      }
    }, wait);
    return () => clearTimeout(timer);
  }, [sessionToken, sessionSeconds]);

  // Role names from the server: the Super Administrator can rename roles and
  // add new ones (System setup), so the screens use the names saved there.
  const sessionUserId = session?.user?.id;
  const [, setRoleNamesLoaded] = useState(0);
  const tokenRef = useRef(sessionToken);
  useEffect(() => { tokenRef.current = sessionToken; }, [sessionToken]);
  useEffect(() => {
    if (!sessionUserId) return undefined;
    let active = true;
    apiRequest('/roles', { token: tokenRef.current })
      .then((data) => {
        if (!active) return;
        applyRoleCatalog(data?.roles);
        setRoleNamesLoaded((n) => n + 1);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [sessionUserId]);
  const [authPage, setAuthPage] = useState('login');
  // The current page comes from the web address, so every page can be
  // bookmarked, refreshed and opened from a link (e.g. a notification).
  const location = useLocation();
  const navigate = useNavigate();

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
    // End the session on the server and remove the cookie; sign out here
    // straight away even if the server cannot be reached.
    sessionCall('/auth/logout').catch(() => {});
    setSession(null);
    setAccountOpen(false);
    setMobileSidebarOpen(false);
  }, []);

  // Sign out a tab left open with nobody using it (shared facility computers).
  const handleIdle = useCallback(() => {
    setLoginNotice('You were signed out because nobody used the app for a while. Please sign in again.');
    handleLogout();
  }, [handleLogout]);
  const idle = useIdleSignOut({ active: Boolean(session), onTimeout: handleIdle });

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

  if (sessionChecking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f4fbf8] text-[#123f3a]">
        <p className="text-sm font-medium">Verifying your session...</p>
      </div>
    );
  }

  if (sessionError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f4fbf8] px-4 text-[#123f3a]">
        <div className="w-full max-w-md rounded-2xl bg-white p-8 text-center shadow-sm">
          <h1 className="text-lg font-semibold">
            Unable to verify your session
          </h1>
          <p className="mt-3 text-sm text-slate-600">
            The server could not verify your login. Check your connection
            and try again.
          </p>
          <button
            type="button"
            onClick={() => {
              setSessionChecking(true);
              setVerificationAttempt((attempt) => attempt + 1);
            }}
            className="mt-6 rounded-lg bg-[#087f73] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#06695f]"
          >
            Retry verification
          </button>
        </div>
      </div>
    );
  }

  if (!session) {
    if (authPage === 'register') {
      return (
        <Register onBackToLogin={() => setAuthPage('login')} />
      );
    }

    return (
      <Login
        notice={loginNotice}
        onLogin={(data) => {
          setLoginNotice('');
          // Stay on the address the user asked for, so a link opened
          // before signing in still lands on the right page.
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

  const isSuperAdmin = roles.some(
    (assignment) =>
      assignment.roleCode === 'super_admin' &&
      assignment.scopeType === 'national'
  );

  // Holders, at state level, of a role that gives roles (the State CQI
  // Coordinator unless the Super Administrator changed it on System setup).
  const isStateCoordinator = roles.some(
    (assignment) =>
      givesRoles(assignment.roleCode) &&
      assignment.scopeType === 'state'
  );

  // System setup: the Super Administrator, and holders (at state level) of a
  // role that sets their state's approval chain (State CQI Coordinator).
  const canOpenSetup = isSuperAdmin || roles.some(
    (assignment) => setsChain(assignment.roleCode) && assignment.scopeType === 'state'
  );

  // Registrations and role assignment: Super Admin (all states) and
  // holders of a role that gives roles (own state).
  const canReviewRegistrations =
    isSuperAdmin || isStateCoordinator;

  // LGA and facility staff see their own account and a read-only team list.
  const hasTeamRole = roles.some((assignment) =>
    ['lga_supervisor', 'facility_focal', 'facility_team_member'].includes(assignment.roleCode));
  const canOpenUsers = canReviewRegistrations || hasTeamRole;

  // Locations: national, state and LGA roles. Facility staff see their facility on My Profile.
  const canOpenLocations = roles.some((assignment) => ['national', 'state', 'lga'].includes(assignment.scopeType));

  // Recommendations: everyone except GON Administrators, who do not see plans' working detail.
  const canOpenRecommendations = roles.some((assignment) => assignment.roleCode !== 'gon_administrator');
  // Verification of results: M&E Officers, and the Super Administrator.
  // Reports: every role except Facility Team Members (requirements section 14).
  const canOpenReports = roles.some((assignment) => assignment.roleCode !== 'facility_team_member');
  const canOpenVerification = roles.some((assignment) => assignment.roleCode === 'me_officer' || assignment.roleCode === 'super_admin');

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
      path: '/dashboard',
      label: 'Dashboard',
      icon: LayoutDashboard
    },
    ...(canOpenLocations
      ? [
          {
            id: 'locations',
            path: '/locations',
            label: 'Locations',
            icon: MapPinned
          }
        ]
      : []),
    {
      id: 'cqi',
      path: '/plans',
      label: 'CQI Plans',
      icon: ClipboardList
    },
    ...(canOpenReports
      ? [
          {
            id: 'reports',
            path: '/reports',
            label: 'Reports',
            icon: FileBarChart
          }
        ]
      : []),
    ...(canOpenVerification
      ? [
          {
            id: 'verification',
            path: '/verification',
            label: 'Verification',
            icon: ShieldCheck
          }
        ]
      : []),
    ...(canOpenRecommendations
      ? [
          {
            id: 'recommendations',
            path: '/recommendations',
            label: 'Recommendations',
            icon: Lightbulb
          }
        ]
      : []),
    {
      id: 'templates',
      path: '/templates',
      label: 'CQI Templates',
      icon: LayoutTemplate
    },
    ...(canOpenSetup
      ? [
          {
            id: 'setup',
            path: '/setup',
            label: 'System setup',
            icon: Settings2
          }
        ]
      : []),
    ...(canOpenUsers
      ? [
          {
            id: 'users',
            path: '/users',
            label: canReviewRegistrations ? 'Users' : 'My Profile',
            icon: UserRoundCheck
          }
        ]
      : [])
  ];

  const activePage =
    navigation.find(
      (item) =>
        location.pathname === item.path ||
        location.pathname.startsWith(`${item.path}/`)
    ) ||
    (location.pathname === '/account'
      ? { id: 'account', label: 'Sign-in details', path: '/account' }
      : navigation[0]);

  function navigateTo(pageId) {
    const item = navigation.find((entry) => entry.id === pageId);
    if (!item) return;

    navigate(item.path);
    setMobileSidebarOpen(false);
    setAccountOpen(false);
  }

  // ============================================
  // APPLICATION INTERFACE
  // ============================================

  return (
    <div className="min-h-screen bg-[#f6f8f8] text-[#123f3a]">

      {/* IDLE WARNING: shown shortly before signing out an unused tab */}
      {idle.secondsLeft !== null && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4">
          <div role="alertdialog" aria-modal="true" aria-labelledby="idle-title" aria-describedby="idle-text"
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
            <h2 id="idle-title" className="text-lg font-bold text-[#123f3a]">Are you still there?</h2>
            <p id="idle-text" className="mt-2 text-sm text-[#4d6660]">
              Nobody has used the app for a while. To keep the account safe on a shared computer, you will be signed out in{' '}
              <strong aria-live="polite">{idle.secondsLeft >= 60 ? `${Math.ceil(idle.secondsLeft / 60)} minute${idle.secondsLeft > 60 ? 's' : ''}` : `${idle.secondsLeft} seconds`}</strong>.
            </p>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" onClick={handleLogout}
                className="rounded-lg border border-[#b4c9c3] bg-white px-4 py-2 text-sm font-semibold text-[#2e4a44] hover:bg-[#f3f8f6]">
                Sign out now
              </button>
              <button type="button" onClick={idle.stayActive} autoFocus
                className="rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066a60]">
                Stay signed in
              </button>
            </div>
          </div>
        </div>
      )}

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
          token={session.accessToken}
          onUnauthorized={handleLogout}
          navigateTo={(path) => { setAccountOpen(false); navigate(path); }}
        />
        {/* ===================================== */}
        {/* DASHBOARD AND PAGE CONTENT */}
        {/* ===================================== */}

        <main className="mx-auto w-full max-w-[1600px] px-4 py-6 md:px-8 md:py-8">

          <Routes>
            <Route path="/" element={<Navigate to="/dashboard" replace />} />

            <Route
              path="/dashboard"
              element={
                <Suspense fallback={<p className="py-16 text-center text-sm text-[#4a6660]">Loading your dashboard…</p>}>
                  <Dashboard
                    user={user}
                    token={session.accessToken}
                    roles={roles}
                    onSessionExpired={handleLogout}
                  />
                </Suspense>
              }
            />

            <Route
              path="/locations"
              element={
                canOpenLocations ? (
                  <Locations
                    token={session.accessToken}
                    onSessionExpired={handleLogout}
                  />
                ) : (
                  <Navigate to="/users" replace />
                )
              }
            />

            <Route path="/geography" element={<Navigate to="/locations" replace />} />

            <Route
              path="/plans"
              element={
                <PlansList
                  token={session.accessToken}
                  roles={roles}
                  onSessionExpired={handleLogout}
                />
              }
            />

            <Route
              path="/plans/new"
              element={
                <NewPlan
                  token={session.accessToken}
                  roles={roles}
                  onSessionExpired={handleLogout}
                />
              }
            />

            {/* The plan workspace tabs will live under /plans/:reference/... */}
            <Route
              path="/plans/:reference/*"
              element={
                <PlanRoute
                  token={session.accessToken}
                  roles={roles}
                  currentUserId={user.id}
                  onSessionExpired={handleLogout}
                />
              }
            />

            <Route
              path="/users"
              element={
                canOpenUsers ? (
                  <Users token={session.accessToken} roles={roles} onSessionExpired={handleLogout} />
                ) : (
                  <Navigate to="/dashboard" replace />
                )
              }
            />

            <Route path="/registrations" element={<Navigate to="/users?tab=pending" replace />} />

            <Route
              path="/account"
              element={
                <Account
                  token={session.accessToken}
                  onSessionExpired={handleLogout}
                  onPasswordChanged={(text) => {
                    handleLogout();
                    setLoginNotice(text);
                  }}
                />
              }
            />

            <Route
              path="/templates"
              element={
                <Templates token={session.accessToken} onSessionExpired={handleLogout} isSuperAdmin={isSuperAdmin} />
              }
            />

            <Route
              path="/reports"
              element={
                canOpenReports ? (
                  <Reports token={session.accessToken} onSessionExpired={handleLogout} />
                ) : (
                  <Navigate to="/dashboard" replace />
                )
              }
            />

            <Route
              path="/verification"
              element={
                canOpenVerification ? (
                  <Verification token={session.accessToken} onSessionExpired={handleLogout} />
                ) : (
                  <Navigate to="/dashboard" replace />
                )
              }
            />

            <Route
              path="/recommendations"
              element={
                canOpenRecommendations ? (
                  <Recommendations token={session.accessToken} onSessionExpired={handleLogout} />
                ) : (
                  <Navigate to="/dashboard" replace />
                )
              }
            />

            <Route
              path="/setup"
              element={
                canOpenSetup ? (
                  <Suspense fallback={<p className="py-16 text-center text-sm text-[#4a6660]">Loading…</p>}>
                    <SystemSetup token={session.accessToken} onSessionExpired={handleLogout} isSuperAdmin={isSuperAdmin} />
                  </Suspense>
                ) : (
                  <Navigate to="/dashboard" replace />
                )
              }
            />

            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>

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
        onOpenAccount={() => {
          setAccountOpen(false);
          navigate('/account');
        }}
      />

    </div>
  );
}
