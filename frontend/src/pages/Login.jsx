import { useState } from 'react';

import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  Mail,
  ShieldCheck
} from 'lucide-react';

import { API_BASE } from '../lib/api.js';
import ClarifyRegistration from '../components/users/ClarifyRegistration.jsx';
import ReplaceTemporaryPassword from '../components/users/ReplaceTemporaryPassword.jsx';
import { BrandMark, BrandName } from '../components/brand/BrandMark.jsx';
import { BRAND } from '../lib/brand.js';

export default function Login({ onLogin, onCreateAccount, notice: initialNotice = '' }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [clarify, setClarify] = useState(null);
  const [notice, setNotice] = useState(initialNotice);
  const [mustChange, setMustChange] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    if (loading) return;
    await signIn(password);
  }

  async function signIn(passwordToUse) {
    setError('');
    setClarify(null);
    setMustChange(false);
    setNotice('');
    setLoading(true);

    try {
      const response = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        // Lets the server set the HttpOnly session cookie.
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          email: email.trim(),
          password: passwordToUse
        })
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        if (response.status === 401) {
          throw new Error(
            'Invalid email address or password. Please try again.'
          );
        }

        if (response.status === 403) {
          if (data.code === 'password_change_required') {
            setMustChange(true);
            return;
          }
          if (data.code === 'clarification_requested') {
            setClarify({ note: data.note, request: data.request });
            return;
          }
          throw new Error(
            data.error || 'Your account is not yet approved for access. Please contact your administrator.'
          );
        }

        if (response.status === 429) {
          throw new Error(
            data.error || 'Too many sign-in attempts. Please wait 15 minutes and try again.'
          );
        }

        throw new Error(
          data.error || 'Unable to sign in. Please try again.'
        );
      }

      if (!data.accessToken || !data.user) {
        throw new Error(
          'The server returned an incomplete login response.'
        );
      }

      // Preserve the complete authenticated session,
      // including verified roles and geographic scope.
      onLogin(data);

    } catch (err) {
      setError(
        err instanceof TypeError
          ? 'Unable to connect to the server. Please check that the backend is running.'
          : err.message || 'An unexpected error occurred.'
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative isolate flex min-h-screen items-center justify-center overflow-hidden bg-gradient-to-br from-[#e0f5ee] via-[#f4fbf8] to-[#d8f0e9] p-3 text-[#123f3a] sm:p-6 lg:p-8">

      {/* ===================================== */}
      {/* DECORATIVE HEALTHCARE BACKGROUND */}
      {/* ===================================== */}

      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      >

        {/* Upper-left soft gradient */}
        <div className="absolute -left-32 -top-40 h-[440px] w-[440px] rounded-full bg-[#bce9db]/40 blur-3xl" />

        {/* Lower-right soft gradient */}
        <div className="absolute -bottom-48 -right-36 h-[540px] w-[540px] rounded-full bg-[#a7dfd1]/35 blur-3xl" />

        {/* Upper-right circular patterns */}
        <div className="absolute -right-28 -top-36 h-[420px] w-[420px] rounded-full border border-[#8bcfbd]/30" />

        <div className="absolute -right-20 -top-28 h-[360px] w-[360px] rounded-full border border-[#8bcfbd]/25" />

        {/* Lower-left circular patterns */}
        <div className="absolute -bottom-48 -left-36 h-[480px] w-[480px] rounded-full border border-[#8bcfbd]/30" />

        <div className="absolute -bottom-40 -left-28 h-[420px] w-[420px] rounded-full border border-[#8bcfbd]/25" />

        {/* Faint healthcare crosses */}
        <span className="absolute left-[7%] top-[12%] text-7xl font-bold text-[#8bcfbd]/20">
          +
        </span>

        <span className="absolute right-[7%] top-[17%] text-8xl font-bold text-[#8bcfbd]/20">
          +
        </span>

        <span className="absolute bottom-[12%] right-[8%] text-8xl font-bold text-[#8bcfbd]/20">
          +
        </span>

        {/* Left decorative dots */}
        <div
          className="absolute left-[3%] top-[36%] h-32 w-32 opacity-30"
          style={{
            backgroundImage:
              'radial-gradient(#77c7b4 1.5px, transparent 1.5px)',
            backgroundSize: '22px 22px'
          }}
        />

        {/* Right decorative dots */}
        <div
          className="absolute bottom-[26%] right-[3%] h-32 w-32 opacity-30"
          style={{
            backgroundImage:
              'radial-gradient(#77c7b4 1.5px, transparent 1.5px)',
            backgroundSize: '22px 22px'
          }}
        />

      </div>

      {/* ===================================== */}
      {/* MAIN LOGIN CONTAINER */}
      {/* ===================================== */}

      <div className="relative z-10 grid w-full max-w-[1180px] overflow-hidden rounded-[28px] border-2 border-[#a5cbbf] bg-white shadow-[0_24px_70px_rgba(18,63,58,0.12)] lg:min-h-[700px] lg:grid-cols-2">

        {/* ===================================== */}
        {/* LEFT: HEALTHCARE BRANDING PANEL */}
        {/* ===================================== */}

        <section className="relative flex flex-col overflow-hidden bg-gradient-to-br from-[#123f3a] via-[#15584f] to-[#087f73] px-7 py-9 text-white sm:px-10 lg:px-12 lg:py-12">

          {/* Decorative shapes inside branding panel */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full border border-white/10"
          />

          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-32 -left-24 h-80 w-80 rounded-full bg-white/5"
          />

          <div className="relative z-10 flex h-full flex-col">

            {/* Application branding */}
            <div className="flex items-center gap-3">

              <BrandMark size={48} />

              <div>
                <p className="text-xl font-bold tracking-tight">
                  <BrandName />
                </p>

                <p className="text-xs text-[#c4e5dc]">
                  {BRAND.fullName}
                </p>
              </div>

            </div>

            {/* Main branding message */}
            <div className="mt-12 lg:mt-24">

              <p className="mb-4 text-xs font-bold uppercase tracking-[0.2em] text-[#a7e7d3]">
                Continuous Quality Improvement
              </p>

              <h1 className="max-w-md text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
                {BRAND.tagline}
              </h1>

              <p className="mt-5 max-w-md text-sm leading-7 text-[#d5eae5]">
                Plan, track and review CQI projects across facilities, LGAs and states, in one place.
              </p>

              {/* Healthcare heartbeat illustration */}
              <div className="my-9 max-w-md">
                <svg
                  viewBox="0 0 420 90"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  className="h-auto w-full"
                  aria-hidden="true"
                >
                  <path
                    d="M0 45 H86 L108 45 L127 12 L151 80 L173 34 L190 45 H263 L280 45 L299 20 L320 72 L340 45 H420"
                    stroke="#8EE0C7"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>

              {/* CQI capabilities */}
              <div className="space-y-5">

                {[
                  'Facility CQI planning and monitoring',
                  'SMART objectives and progress tracking',
                  'Structured review and approval workflows'
                ].map((feature) => (
                  <div
                    key={feature}
                    className="flex items-start gap-3"
                  >
                    <CheckCircle2
                      size={19}
                      className="mt-0.5 shrink-0 text-[#8ee0c7]"
                    />

                    <p className="text-sm leading-6 text-[#e1f4ee]">
                      {feature}
                    </p>
                  </div>
                ))}

              </div>

            </div>

            {/* Footer: who developed it */}
            <footer className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-white/15 pt-5 text-xs text-[#b6dcd2]">
              <p>
                Developed by <strong className="font-semibold text-white">{BRAND.developedBy}</strong>
              </p>
              <p>
                {BRAND.name} v{BRAND.version} · © {BRAND.year}
              </p>
            </footer>

          </div>
        </section>

        {/* ===================================== */}
        {/* RIGHT: LOGIN PANEL */}
        {/* ===================================== */}

        <section className="flex items-center justify-center bg-white px-6 py-10 sm:px-10 lg:px-14 lg:py-14">

          <div className="w-full max-w-[410px]">

            {/* Approved welcome content */}
            <div className="mb-8">

              <div className="mb-5 inline-flex items-center gap-2 rounded-full bg-[#eaf7f1] px-3 py-2 text-xs font-semibold text-[#087f73]">
                <ShieldCheck size={16} />
                Secure user access
              </div>

              <h2 className="text-3xl font-bold tracking-tight text-[#123f3a]">
                Welcome back
              </h2>

              <p className="mt-3 text-sm leading-7 text-[#4a6660]">
                Sign in to manage and monitor healthcare
                quality improvement activities.
              </p>

            </div>

            {/* Login form */}
            <form
              onSubmit={handleSubmit}
              className="space-y-6"
            >

              {/* Email field */}
              <div>
                <label
                  htmlFor="email"
                  className="mb-2 block text-sm font-semibold text-[#123f3a]"
                >
                  Email Address
                </label>

                <div className="flex items-center gap-3 rounded-xl border-2 border-[#8dbbae] bg-[#f8fcfa] px-4 transition-colors focus-within:border-[#087f73] focus-within:ring-2 focus-within:ring-[#087f73]/20">

                  <Mail
                    size={19}
                    className="shrink-0 text-[#4a6660]"
                  />

                  <input
                    id="email"
                    type="email"
                    required
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={email}
                    onChange={(event) => {
                      setEmail(event.target.value);
                      setError('');
                    }}
                    placeholder="Enter your email address"
                    className="min-w-0 w-full bg-transparent py-3.5 text-sm text-[#123f3a] outline-none placeholder:text-[#6b8580]"
                  />

                </div>
              </div>

              {/* Password field */}
              <div>
                <label
                  htmlFor="password"
                  className="mb-2 block text-sm font-semibold text-[#123f3a]"
                >
                  Password
                </label>

                <div className="flex items-center gap-3 rounded-xl border-2 border-[#8dbbae] bg-[#f8fcfa] px-4 transition-colors focus-within:border-[#087f73] focus-within:ring-2 focus-within:ring-[#087f73]/20">

                  <LockKeyhole
                    size={19}
                    className="shrink-0 text-[#4a6660]"
                  />

                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => {
                      setPassword(event.target.value);
                      setError('');
                    }}
                    placeholder="Enter your password"
                    className="min-w-0 w-full bg-transparent py-3.5 text-sm text-[#123f3a] outline-none placeholder:text-[#6b8580]"
                  />

                  {/* Password visibility toggle */}
                  <button
                    type="button"
                    onClick={() =>
                      setShowPassword((value) => !value)
                    }
                    aria-label={
                      showPassword
                        ? 'Hide password'
                        : 'Show password'
                    }
                    aria-pressed={showPassword}
                    className="shrink-0 rounded-lg p-1 text-[#4a6660] hover:bg-[#eaf5f0] hover:text-[#087f73]"
                  >
                    {showPassword ? (
                      <EyeOff size={19} />
                    ) : (
                      <Eye size={19} />
                    )}
                  </button>

                </div>
              </div>

              {notice && (
                <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-800">
                  {notice}
                </div>
              )}

              {mustChange && (
                <ReplaceTemporaryPassword
                  email={email.trim()}
                  temporaryPassword={password}
                  onDone={(newPassword) => {
                    setPassword(newPassword);
                    signIn(newPassword);
                  }}
                />
              )}

              {clarify && (
                <ClarifyRegistration
                  email={email.trim()}
                  password={password}
                  note={clarify.note}
                  request={clarify.request}
                  onDone={(text) => { setClarify(null); setNotice(text); }}
                />
              )}

              {/* Authentication error */}
              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm leading-6 text-red-700"
                >
                  {error}
                </div>
              )}

              {/* Sign-in button */}
              <button
                type="submit"
                disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#087f73] px-5 py-3.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#066b61] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#087f73] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <LoaderCircle
                      size={19}
                      className="animate-spin"
                    />
                    Signing in...
                  </>
                ) : (
                  <>
                    Sign In
                    <ArrowRight size={18} />
                  </>
                )}
              </button>

            </form>

            {/* CREATE ACCOUNT LINK */}
            <div className="mt-6 text-center">
              <p className="text-sm text-[#4a6660]">
                Don't have an account?{' '}
                <button
                  type="button"
                  onClick={onCreateAccount}
                  className="font-semibold text-[#087f73] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#087f73]"
                >
                  Create Account
                </button>
              </p>
            </div>

            {/* Security information */}
            <div className="mt-9 border-t border-[#cddcd7] pt-6">

              <div className="flex items-start gap-3">

                <ShieldCheck
                  size={18}
                  className="mt-0.5 shrink-0 text-[#087f73]"
                />

                <p className="text-xs leading-6 text-[#4a6660]">
                  Access is restricted to approved users.
                  Your permissions are determined by your
                  assigned role and geographic scope.
                </p>

              </div>

            </div>

          </div>
        </section>

      </div>
    </div>
  );
}
