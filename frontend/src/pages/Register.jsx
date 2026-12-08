import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  Mail,
  MapPin,
  ShieldCheck,
  UserRound
} from 'lucide-react';

import { API_BASE } from '../lib/api.js';
import { BrandMark, BrandName } from '../components/brand/BrandMark.jsx';
import { BRAND } from '../lib/brand.js';

const initialForm = {
  fullName: '',
  email: '',
  password: '',
  confirmPassword: '',
  nationalLevel: false,
  stateId: '',
  lgaId: '',
  facilityId: ''
};

export default function Register({ onBackToLogin }) {
  const [form, setForm] = useState(initialForm);
  const [states, setStates] = useState([]);
  const [lgas, setLgas] = useState([]);
  const [facilities, setFacilities] = useState([]);

  const [loadingStates, setLoadingStates] = useState(true);
  const [loadingLgas, setLoadingLgas] = useState(false);
  const [loadingFacilities, setLoadingFacilities] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const inputClass =
    'w-full rounded-xl border-2 border-[#8dbbae] bg-[#f8fcfa] px-4 py-3 text-sm text-[#123f3a] outline-none transition focus:border-[#087f73] focus:ring-2 focus:ring-[#087f73]/20';

  const labelClass =
    'mb-2 block text-sm font-semibold text-[#123f3a]';

 function updateField(name, value) {
  setForm((previous) => ({
    ...previous,
    [name]: value,
    ...(name === 'nationalLevel'
      ? { stateId: '', lgaId: '', facilityId: '' }
      : {}),
    ...(name === 'stateId'
      ? { lgaId: '', facilityId: '' }
      : {}),
    ...(name === 'lgaId'
      ? { facilityId: '' }
      : {})
  }));

  if (name === 'stateId' || name === 'nationalLevel') {
    setLgas([]);
    setFacilities([]);
    setLoadingLgas(false);
    setLoadingFacilities(false);
  }

  if (name === 'lgaId') {
    setFacilities([]);
    setLoadingFacilities(false);
  }

  setError('');
}

  // Load active states.
  useEffect(() => {
    const controller = new AbortController();

    async function loadStates() {
      setLoadingStates(true);

      try {
        const response = await fetch(
          `${API_BASE}/auth/registration/states`,
          { signal: controller.signal }
        );

        if (!response.ok) {
          throw new Error('Unable to load states.');
        }

        const data = await response.json().catch(() => ({}));
        setStates(Array.isArray(data) ? data : []);
      } catch (err) {
        if (err.name !== 'AbortError') {
          setError(
            'Unable to load states. Check your connection and try again.'
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoadingStates(false);
        }
      }
    }

    loadStates();

    return () => controller.abort();
  }, []);

  // Load LGAs for the selected state.
  useEffect(() => {
    const controller = new AbortController();

    if (!form.stateId) {
      return () => controller.abort();
    }

    async function loadLgas() {
      setLoadingLgas(true);

      try {
        const response = await fetch(
          `${API_BASE}/auth/registration/lgas?state_id=${encodeURIComponent(form.stateId)}`,
          { signal: controller.signal }
        );

        if (!response.ok) {
          throw new Error('Unable to load LGAs.');
        }

        const data = await response.json().catch(() => ({}));
        setLgas(Array.isArray(data) ? data : []);
      } catch (err) {
        if (err.name !== 'AbortError') {
          setError(
            'Unable to load LGAs for the selected state.'
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoadingLgas(false);
        }
      }
    }

    loadLgas();

    return () => controller.abort();
  }, [form.stateId]);

  // Load facilities for the selected LGA.
  useEffect(() => {
    const controller = new AbortController();

    if (!form.lgaId) {
      return () => controller.abort();
    }

    async function loadFacilities() {
      setLoadingFacilities(true);

      try {
        const response = await fetch(
          `${API_BASE}/auth/registration/facilities?lga_id=${encodeURIComponent(form.lgaId)}`,
          { signal: controller.signal }
        );

        if (!response.ok) {
          throw new Error('Unable to load facilities.');
        }

        const data = await response.json().catch(() => ({}));
        setFacilities(Array.isArray(data) ? data : []);
      } catch (err) {
        if (err.name !== 'AbortError') {
          setError(
            'Unable to load facilities for the selected LGA.'
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoadingFacilities(false);
        }
      }
    }

    loadFacilities();

    return () => controller.abort();
  }, [form.lgaId]);

  async function handleSubmit(event) {
    event.preventDefault();

    if (submitting) return;

    setError('');
    setSuccess('');

    if (form.password.length < 12) {
      setError('Password must contain at least 12 characters.');
      return;
    }

    if (form.password !== form.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    if (!form.nationalLevel && !form.stateId) {
      setError('Please select your state, or tick "I work at national level".');
      return;
    }

    setSubmitting(true);

    try {
      // Only send fields accepted by the backend Zod schema.
      // Confirm password is validated locally, not submitted.
      const payload = {
        fullName: form.fullName.trim(),
        email: form.email.trim().toLowerCase(),
        password: form.password,
        ...(form.nationalLevel
          ? { nationalLevel: true }
          : {
              stateId: form.stateId,
              lgaId: form.lgaId || null,
              facilityId: form.facilityId || null
            })
      };

      const response = await fetch(
        `${API_BASE}/auth/register`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(payload)
        }
      );

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        if (response.status === 409) {
          throw new Error(
            'This email address is already registered.'
          );
        }

        if (response.status === 429) {
          throw new Error(
            'Too many registration attempts. Please try again later.'
          );
        }

        throw new Error(
          data.error || 'Registration could not be completed.'
        );
      }

      setSuccess(
        data.message ||
        'Registration received. Await administrator review.'
      );

      // Clear sensitive fields after successful submission.
      setForm(initialForm);
      setShowPassword(false);
      setShowConfirmPassword(false);

    } catch (err) {
      setError(
        err instanceof TypeError
          ? 'Unable to connect to the server. Please try again.'
          : err.message || 'Registration failed.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="relative isolate flex min-h-screen items-center justify-center overflow-hidden bg-gradient-to-br from-[#e0f5ee] via-[#f4fbf8] to-[#d8f0e9] p-3 text-[#123f3a] sm:p-6 lg:p-8">

      {/* Decorative outer background */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute -left-32 -top-40 h-[440px] w-[440px] rounded-full bg-[#bce9db]/40 blur-3xl" />
        <div className="absolute -bottom-48 -right-36 h-[540px] w-[540px] rounded-full bg-[#a7dfd1]/35 blur-3xl" />
        <div className="absolute -right-28 -top-36 h-[420px] w-[420px] rounded-full border border-[#8bcfbd]/30" />
        <div className="absolute -bottom-48 -left-36 h-[480px] w-[480px] rounded-full border border-[#8bcfbd]/30" />

        <span className="absolute left-[7%] top-[12%] text-7xl font-bold text-[#8bcfbd]/20">
          +
        </span>
        <span className="absolute right-[7%] top-[17%] text-8xl font-bold text-[#8bcfbd]/20">
          +
        </span>
        <span className="absolute bottom-[12%] right-[8%] text-8xl font-bold text-[#8bcfbd]/20">
          +
        </span>
      </div>

      <div className="relative z-10 grid w-full max-w-[1180px] overflow-hidden rounded-[28px] border-2 border-[#a5cbbf] bg-white shadow-[0_24px_70px_rgba(18,63,58,0.12)] lg:grid-cols-2">

        {/* LEFT BRANDING PANEL */}
        <section className="relative flex flex-col overflow-hidden bg-gradient-to-br from-[#123f3a] via-[#15584f] to-[#087f73] px-7 py-9 text-white sm:px-10 lg:px-12 lg:py-12">

          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full border border-white/10"
          />

          <div className="relative z-10 flex h-full flex-col">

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

            <div className="mt-12 lg:mt-24">
              <p className="mb-4 text-xs font-bold uppercase tracking-[0.2em] text-[#a7e7d3]">
                Continuous Quality Improvement
              </p>

              <h1 className="max-w-md text-3xl font-bold leading-tight sm:text-4xl">
                {BRAND.tagline}
              </h1>

              <p className="mt-5 text-sm leading-7 text-[#d5eae5]">
                Plan, track and review CQI projects across facilities, LGAs and states, in one place.
              </p>

              <svg
                viewBox="0 0 420 90"
                fill="none"
                className="my-9 w-full"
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
                    <p className="text-sm text-[#e1f4ee]">
                      {feature}
                    </p>
                  </div>
                ))}
              </div>
            </div>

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

        {/* RIGHT REGISTRATION PANEL */}
        <section className="bg-white px-6 py-10 sm:px-10 lg:px-12 lg:py-12">
          <div className="mx-auto w-full max-w-[440px]">

            <div className="mb-7">
              <div className="mb-4 inline-flex items-center gap-2 rounded-full bg-[#eaf7f1] px-3 py-2 text-xs font-semibold text-[#087f73]">
                <ShieldCheck size={16} />
                Secure account registration
              </div>

              <h2 className="text-3xl font-bold text-[#123f3a]">
                Create Account
              </h2>

              <p className="mt-3 text-sm leading-6 text-[#4a6660]">
                Register to participate in healthcare quality
                improvement activities. Your account will be
                reviewed before access is granted.
              </p>
            </div>

            {success ? (
              <div className="space-y-5">
                <div
                  role="status"
                  className="rounded-2xl border-2 border-[#8dbbae] bg-[#eaf7f1] p-6"
                >
                  <CheckCircle2
                    size={36}
                    className="mb-4 text-[#087f73]"
                  />

                  <h3 className="text-xl font-bold">
                    Registration Submitted
                  </h3>

                  <p className="mt-3 text-sm leading-6 text-[#456c63]">
                    {success}
                  </p>

                  <p className="mt-3 text-sm leading-6 text-[#456c63]">
                    You will be able to sign in once an
                    administrator approves your account
                    and assigns your access permissions.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={onBackToLogin}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#087f73] px-5 py-3.5 font-semibold text-white hover:bg-[#066b61]"
                >
                  <ArrowLeft size={18} />
                  Back to Sign In
                </button>
              </div>
            ) : (
              <form
                onSubmit={handleSubmit}
                className="space-y-5"
              >
                {/* FULL NAME */}
                <div>
                  <label htmlFor="fullName" className={labelClass}>
                    Full Name
                  </label>

                  <div className="relative">
                    <UserRound
                      size={18}
                      className="absolute left-4 top-1/2 -translate-y-1/2 text-[#4a6660]"
                    />

                    <input
                      id="fullName"
                      type="text"
                      required
                      minLength={2}
                      maxLength={180}
                      autoComplete="name"
                      value={form.fullName}
                      onChange={(e) =>
                        updateField('fullName', e.target.value)
                      }
                      placeholder="Enter your full name"
                      className={`${inputClass} pl-11`}
                    />
                  </div>
                </div>

                {/* EMAIL */}
                <div>
                  <label htmlFor="registerEmail" className={labelClass}>
                    Email Address
                  </label>

                  <div className="relative">
                    <Mail
                      size={18}
                      className="absolute left-4 top-1/2 -translate-y-1/2 text-[#4a6660]"
                    />

                    <input
                      id="registerEmail"
                      type="email"
                      required
                      maxLength={254}
                      autoComplete="email"
                      value={form.email}
                      onChange={(e) =>
                        updateField('email', e.target.value)
                      }
                      placeholder="Enter your email address"
                      className={`${inputClass} pl-11`}
                    />
                  </div>
                </div>

                {/* PASSWORD */}
                <div>
                  <label htmlFor="registerPassword" className={labelClass}>
                    Password
                  </label>

                  <div className="relative">
                    <LockKeyhole
                      size={18}
                      className="absolute left-4 top-1/2 -translate-y-1/2 text-[#4a6660]"
                    />

                    <input
                      id="registerPassword"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={12}
                      maxLength={128}
                      autoComplete="new-password"
                      value={form.password}
                      onChange={(e) =>
                        updateField('password', e.target.value)
                      }
                      placeholder="Minimum 12 characters"
                      className={`${inputClass} pl-11 pr-12`}
                    />

                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-[#4a6660]"
                    >
                      {showPassword ? <EyeOff size={19} /> : <Eye size={19} />}
                    </button>
                  </div>
                </div>

                {/* CONFIRM PASSWORD */}
                <div>
                  <label htmlFor="confirmPassword" className={labelClass}>
                    Confirm Password
                  </label>

                  <div className="relative">
                    <LockKeyhole
                      size={18}
                      className="absolute left-4 top-1/2 -translate-y-1/2 text-[#4a6660]"
                    />

                    <input
                      id="confirmPassword"
                      type={showConfirmPassword ? 'text' : 'password'}
                      required
                      autoComplete="new-password"
                      value={form.confirmPassword}
                      onChange={(e) =>
                        updateField('confirmPassword', e.target.value)
                      }
                      placeholder="Re-enter your password"
                      className={`${inputClass} pl-11 pr-12`}
                    />

                    <button
                      type="button"
                      onClick={() =>
                        setShowConfirmPassword((v) => !v)
                      }
                      aria-label={
                        showConfirmPassword
                          ? 'Hide confirmation password'
                          : 'Show confirmation password'
                      }
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-[#4a6660]"
                    >
                      {showConfirmPassword
                        ? <EyeOff size={19} />
                        : <Eye size={19} />}
                    </button>
                  </div>
                </div>

                {/* GEOGRAPHY */}
                <div className="border-t border-[#cddcd7] pt-5">
                  <div className="mb-4 flex items-center gap-2">
                    <MapPin size={19} className="text-[#087f73]" />
                    <h3 className="font-semibold">
                      Geographic Information
                    </h3>
                  </div>

                  <p className="mb-5 text-xs leading-5 text-[#4a6660]">
                    Select your location. Geographic information
                    helps administrators review your registration;
                    it does not automatically grant access.
                  </p>

                  <label
                    htmlFor="national-level"
                    className={`mb-5 flex cursor-pointer items-start gap-3 rounded-xl border-2 p-4 transition ${
                      form.nationalLevel
                        ? 'border-[#087f73] bg-[#e6f4f0]'
                        : 'border-[#b4c9c3] bg-white hover:border-[#8dbbae]'
                    }`}
                  >
                    <input
                      id="national-level"
                      type="checkbox"
                      checked={form.nationalLevel}
                      disabled={submitting}
                      onChange={(e) => updateField('nationalLevel', e.target.checked)}
                      className="mt-0.5 h-5 w-5 shrink-0 accent-[#087f73]"
                    />
                    <span>
                      <span className="block text-sm font-semibold text-[#123f3a]">
                        I work at national level
                      </span>
                      <span className="mt-1 block text-xs leading-5 text-[#4a6660]">
                        Tick this if you do not work for one state, for example
                        as a National Administrator or national M&amp;E Officer.
                      </span>
                    </span>
                  </label>

                  {form.nationalLevel ? (
                    <p
                      role="status"
                      className="rounded-xl border border-[#9fd0c5] bg-[#f4fbf8] p-4 text-sm leading-6 text-[#123f3a]"
                    >
                      You do not need to choose a state. Your request goes to
                      the Super Administrator, who assigns national roles.
                    </p>
                  ) : (
                  <div className="space-y-5">
                    <div>
                      <label htmlFor="state" className={labelClass}>
                        State *
                      </label>

                      <select
                        id="state"
                        required={!form.nationalLevel}
                        value={form.stateId}
                        disabled={loadingStates || submitting}
                        onChange={(e) =>
                          updateField('stateId', e.target.value)
                        }
                        className={inputClass}
                      >
                        <option value="">
                          {loadingStates
                            ? 'Loading states...'
                            : 'Select State'}
                        </option>

                        {states.map((state) => (
                          <option key={state.id} value={state.id}>
                            {state.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="lga" className={labelClass}>
                        LGA (Optional)
                      </label>

                      <select
                        id="lga"
                        value={form.lgaId}
                        disabled={
                          !form.stateId ||
                          loadingLgas ||
                          submitting
                        }
                        onChange={(e) =>
                          updateField('lgaId', e.target.value)
                        }
                        className={inputClass}
                      >
                        <option value="">
                          {loadingLgas
                            ? 'Loading LGAs...'
                            : 'Select LGA'}
                        </option>

                        {lgas.map((lga) => (
                          <option key={lga.id} value={lga.id}>
                            {lga.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="facility" className={labelClass}>
                        Health Facility (Optional)
                      </label>

                      <select
                        id="facility"
                        value={form.facilityId}
                        disabled={
                          !form.lgaId ||
                          loadingFacilities ||
                          submitting
                        }
                        onChange={(e) =>
                          updateField('facilityId', e.target.value)
                        }
                        className={inputClass}
                      >
                        <option value="">
                          {loadingFacilities
                            ? 'Loading facilities...'
                            : 'Select Health Facility'}
                        </option>

                        {facilities.map((facility) => (
                          <option
                            key={facility.id}
                            value={facility.id}
                          >
                            {facility.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  )}
                </div>

                {/* ERRORS */}
                {error && (
                  <div
                    role="alert"
                    className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
                  >
                    {error}
                  </div>
                )}

                {/* SUBMIT */}
                <button
                  type="submit"
                  disabled={
                    submitting ||
                    loadingStates ||
                    loadingLgas ||
                    loadingFacilities
                  }
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#087f73] px-5 py-3.5 font-semibold text-white transition hover:bg-[#066b61] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting ? (
                    <>
                      <LoaderCircle
                        size={19}
                        className="animate-spin"
                      />
                      Submitting Registration...
                    </>
                  ) : (
                    'Submit Registration'
                  )}
                </button>

                <p className="text-center text-sm text-[#4a6660]">
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={onBackToLogin}
                    className="font-semibold text-[#087f73] hover:underline"
                  >
                    Sign In
                  </button>
                </p>
              </form>
            )}

          </div>
        </section>

      </div>
    </div>
  );
}
