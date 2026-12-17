import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  IdCard,
  Loader2,
  LocateFixed,
  MailCheck,
  MapPin,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { BrandMark, FIXNOW_TAGLINE } from '../components/BrandMark';
import { GpsMapMarkerItem, LiveGpsMap } from '../components/LiveGpsMap';
import { ProfilePictureUploader } from '../components/ProfilePictureUploader';
import { useAuth } from '../context/AuthContext';
import { HOME_SERVICE_CATEGORIES } from '../data/servicesCatalog';
import { useGeolocation } from '../hooks/useGeolocation';
import { reverseGeocodeAddress } from '../services/mapsGroundingClient';
import { GeoLocation, ServiceCategoryId, UserRole } from '../types/fixnow';
import { formatCnicInput } from '../utils/cnic';
import { formatCoordinates } from '../utils/geo';
import { processImageUpload } from '../utils/imageUpload';

interface AuthScreensProps {
  mode: 'login' | 'register';
  selectedRole: UserRole;
  onChangeMode: (mode: 'login' | 'register') => void;
  onChangeRole: (role: UserRole) => void;
  onBack: () => void;
}

export const AuthScreens: React.FC<AuthScreensProps> = ({
  mode,
  selectedRole,
  onChangeMode,
  onChangeRole,
  onBack,
}) => {
  const {
    login,
    hasAdminAccount,
    appwriteConfigured,
    registerCustomer,
    registerTechnician,
    registerAdmin,
    resendVerificationEmail,
    sendPasswordReset,
  } = useAuth();

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [forgotPasswordOpen, setForgotPasswordOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetSentMessage, setResetSentMessage] = useState<string | null>(null);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [area, setArea] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [department, setDepartment] = useState('Operations & Quality');

  const [categories, setCategories] = useState<ServiceCategoryId[]>(['electrical']);
  const [skills, setSkills] = useState<string[]>(['Electrician']);
  const [experienceYears, setExperienceYears] = useState('4');
  const [hourlyRate, setHourlyRate] = useState('1200');
  const [bio, setBio] = useState('');
  const [profilePicture, setProfilePicture] = useState<string | undefined>(undefined);
  const [cnicNumber, setCnicNumber] = useState('');
  const [cnicImage, setCnicImage] = useState<string | undefined>(undefined);
  const [cnicUploadError, setCnicUploadError] = useState<string | null>(null);
  const cnicFileInputRef = useRef<HTMLInputElement | null>(null);
  const [gpsLocation, setGpsLocation] = useState<GeoLocation | undefined>(undefined);
  const [showMapPicker, setShowMapPicker] = useState(false);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [trackingAddress, setTrackingAddress] = useState(false);
  const [addressTrackNote, setAddressTrackNote] = useState<string | null>(null);
  const geo = useGeolocation();

  const availableSkillsForSelectedCategories = HOME_SERVICE_CATEGORIES.filter((c) =>
    categories.includes(c.id)
  ).flatMap((c) => c.problems.map((p) => p.name));

  const toggleCategory = (catId: ServiceCategoryId) => {
    setErrorMessage(null);
    const next = categories.includes(catId)
      ? categories.filter((c) => c !== catId)
      : [...categories, catId];
    setCategories(next);
    const validSkills = HOME_SERVICE_CATEGORIES.filter((c) => next.includes(c.id)).flatMap((c) =>
      c.problems.map((p) => p.name)
    );
    setSkills((prev) => prev.filter((s) => validSkills.includes(s)));
  };

  const toggleSkill = (skillName: string) => {
    setErrorMessage(null);
    setSkills((prev) =>
      prev.includes(skillName) ? prev.filter((s) => s !== skillName) : [...prev, skillName]
    );
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setResendMessage(null);
    if (!appwriteConfigured) {
      setErrorMessage(
        'Appwrite Cloud environment variables (VITE_APPWRITE_ENDPOINT, VITE_APPWRITE_PROJECT_ID, and VITE_APPWRITE_DATABASE_ID) are not configured yet.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const result = await login(loginEmail, loginPassword, selectedRole);
      if (result.needsEmailVerification) {
        setPendingVerificationEmail(loginEmail.trim().toLowerCase());
      }
      if (result.error) {
        setErrorMessage(result.error);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setResetSentMessage(null);
    setSubmitting(true);
    try {
      const res = await sendPasswordReset(resetEmail);
      if (res.error) {
        setErrorMessage(res.error);
      } else {
        setResetSentMessage(
          `Password reset link sent to ${resetEmail.trim().toLowerCase()}. Check your inbox and open the link to set a new password.`
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    if (!pendingVerificationEmail) return;
    setResendMessage(null);
    setErrorMessage(null);
    setSubmitting(true);
    try {
      const res = await resendVerificationEmail(pendingVerificationEmail);
      if (res.error) {
        setErrorMessage(res.error);
      } else {
        setResendMessage(`Verification email resent to ${pendingVerificationEmail}.`);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setResendMessage(null);

    if (!appwriteConfigured) {
      setErrorMessage(
        'Appwrite Cloud environment variables (VITE_APPWRITE_ENDPOINT, VITE_APPWRITE_PROJECT_ID, and VITE_APPWRITE_DATABASE_ID) are not configured yet.'
      );
      return;
    }

    if (password.length < 8) {
      setErrorMessage('Password must be at least 8 characters.');
      return;
    }

    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      if (selectedRole === 'customer') {
        const result = await registerCustomer({
          fullName,
          email,
          phone,
          password,
          area,
          addressLine,
          profilePicture,
          location: gpsLocation,
        });
        if (result.needsEmailVerification) {
          setPendingVerificationEmail(email.trim().toLowerCase());
          return;
        }
        if (result.error) setErrorMessage(result.error);
        return;
      }

      if (selectedRole === 'technician') {
        const parsedExp = Number(experienceYears);
        const parsedRate = Number(hourlyRate);
        if (Number.isNaN(parsedExp) || parsedExp < 0) {
          setErrorMessage('Enter valid years of experience.');
          return;
        }
        if (Number.isNaN(parsedRate) || parsedRate < 500) {
          setErrorMessage('Visit/hourly rate must be at least Rs. 500.');
          return;
        }
        const result = await registerTechnician({
          fullName,
          email,
          phone,
          password,
          area,
          cnicNumber,
          cnicImage,
          profilePicture,
          categories,
          skills,
          experienceYears: parsedExp,
          hourlyRate: parsedRate,
          bio,
          location: gpsLocation,
        });
        if (result.needsEmailVerification) {
          setPendingVerificationEmail(email.trim().toLowerCase());
          return;
        }
        if (result.error) setErrorMessage(result.error);
        return;
      }

      if (selectedRole === 'admin') {
        const result = await registerAdmin({
          fullName,
          email,
          phone,
          password,
          area,
          department,
          location: gpsLocation,
        });
        if (result.needsEmailVerification) {
          setPendingVerificationEmail(email.trim().toLowerCase());
          return;
        }
        if (result.error) setErrorMessage(result.error);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCnicImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCnicUploadError(null);
    const res = await processImageUpload(file, { maxDimension: 900, quality: 0.8 });
    if (res.error) {
      setCnicUploadError(res.error);
      return;
    }
    if (res.dataUrl) {
      setCnicImage(res.dataUrl);
    }
  };

  const handleDetectGps = async () => {
    setTrackingAddress(true);
    setAddressTrackNote(null);
    try {
      const detected = await geo.detectOnce();
      if (!detected) return;
      setGpsLocation(detected);
      const rev = await reverseGeocodeAddress(detected.lat, detected.lng);
      if (!rev.error && (rev.area || rev.addressLine)) {
        if (rev.area) {
          setArea(rev.area);
        }
        if (rev.addressLine) {
          setAddressLine(rev.addressLine);
        }
        setAddressTrackNote('Address tracked and filled automatically.');
      } else {
        setAddressTrackNote(rev.error || 'GPS coordinates captured. Please verify your city and street address.');
      }
    } finally {
      setTrackingAddress(false);
    }
  };

  const regMarkers: GpsMapMarkerItem[] = gpsLocation
    ? [
        {
          id: 'reg-gps-pin',
          kind: selectedRole === 'technician' ? 'technician_online' : 'customer',
          position: { lat: gpsLocation.lat, lng: gpsLocation.lng },
          title: fullName.trim() || `New ${selectedRole}`,
          subtitle: area.trim() || formatCoordinates(gpsLocation.lat, gpsLocation.lng),
          updatedAt: gpsLocation.updatedAt,
        },
      ]
    : [];

  const canRegisterAdmin = selectedRole === 'admin' && !hasAdminAccount;
  const effectiveMode = selectedRole === 'admin' && hasAdminAccount ? 'login' : mode;
  const showModeToggle = selectedRole !== 'admin' || !hasAdminAccount;

  return (
    <div className="min-h-screen bg-transparent flex flex-col text-[#143321]">
      <header className="sticky top-0 z-20 h-16 px-5 lg:px-10 fixnow-glass-bar border-b flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-medium text-[#143321] hover:text-[#16803C] min-h-[44px] px-2 -ml-2"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Roles</span>
        </button>
        <BrandMark size="sm" showTagline taglineClassName="hidden sm:block" />
        <div className="w-16" aria-hidden="true" />
      </header>

      <main className="flex-1 max-w-xl w-full mx-auto px-4 sm:px-5 py-8 lg:py-12 flex flex-col justify-center">
        <section className="w-full fixnow-glass-card rounded-2xl p-6 sm:p-8">
          <div className="grid grid-cols-3 gap-1 p-1 bg-[#DCFCE7]/60 border border-white/65 rounded-xl mb-6">
            {(['customer', 'technician', 'admin'] as UserRole[]).map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => {
                  setErrorMessage(null);
                  setPendingVerificationEmail(null);
                  setForgotPasswordOpen(false);
                  onChangeRole(role);
                  if (role === 'admin') {
                    onChangeMode(hasAdminAccount ? 'login' : 'register');
                  }
                }}
                className={`py-2 px-1.5 sm:px-3 rounded-lg text-[11px] sm:text-xs font-semibold capitalize transition-colors min-h-[40px] inline-flex items-center justify-center text-center ${
                  selectedRole === role
                    ? 'bg-[#16803C] text-white shadow-xs'
                    : 'text-[#143321] hover:bg-white/55'
                }`}
              >
                {role}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold text-[#16803C] tracking-tight mb-1">
                {FIXNOW_TAGLINE}
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0D3B20]">
                {forgotPasswordOpen
                  ? 'Reset your password'
                  : effectiveMode === 'login'
                    ? `Sign in as ${selectedRole}`
                    : selectedRole === 'admin'
                      ? 'Set up Administrator account'
                      : `Register as ${selectedRole}`}
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 font-normal mt-1">
                {forgotPasswordOpen
                  ? 'Enter your account email to receive a secure password reset link.'
                  : effectiveMode === 'login'
                    ? 'Enter your credentials to open your FixNow workspace.'
                    : selectedRole === 'admin'
                      ? 'Create the primary administrator account to verify technicians and monitor requests.'
                      : 'Provide accurate local details for safe doorstep verification.'}
              </p>
            </div>

            {showModeToggle && !forgotPasswordOpen && (
              <button
                type="button"
                onClick={() => {
                  setErrorMessage(null);
                  setPendingVerificationEmail(null);
                  onChangeMode(effectiveMode === 'login' ? 'register' : 'login');
                }}
                className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 min-h-[40px] px-2.5 inline-flex items-center justify-center text-center"
              >
                {effectiveMode === 'login'
                  ? canRegisterAdmin
                    ? 'Set up admin account'
                    : 'Create account'
                  : 'Already have an account?'}
              </button>
            )}
          </div>

          {!appwriteConfigured && (
            <div className="mt-5 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs space-y-1">
              <p className="font-bold">Appwrite Cloud Setup Required</p>
              <p>
                Set <code className="font-mono font-semibold">VITE_APPWRITE_ENDPOINT</code>,{' '}
                <code className="font-mono font-semibold">VITE_APPWRITE_PROJECT_ID</code>, and{' '}
                <code className="font-mono font-semibold">VITE_APPWRITE_DATABASE_ID</code> in your environment variables to enable Appwrite authentication and syncing.
              </p>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="mt-5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span>{errorMessage}</span>
            </div>
          )}

          {pendingVerificationEmail && (
            <div className="mt-5 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs space-y-2.5">
              <div className="flex items-start gap-2.5">
                <MailCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-bold">Verify Your Email Address</p>
                  <p className="leading-relaxed">
                    We sent a verification link to{' '}
                    <span className="font-semibold">{pendingVerificationEmail}</span>. Confirm your inbox, then sign in below.
                  </p>
                </div>
              </div>
              {resendMessage && (
                <p className="text-[11px] font-semibold text-emerald-800">{resendMessage}</p>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleResendVerification()}
                  className="px-3 py-1.5 rounded-lg bg-white border border-emerald-300 text-emerald-900 font-semibold hover:bg-emerald-100 disabled:opacity-60"
                >
                  Resend Verification Email
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPendingVerificationEmail(null);
                    setLoginEmail(pendingVerificationEmail);
                    onChangeMode('login');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#16803C] text-white font-semibold"
                >
                  Go to Sign In
                </button>
              </div>
            </div>
          )}

          {forgotPasswordOpen ? (
            <form onSubmit={(e) => void handleResetPasswordSubmit(e)} className="mt-6 space-y-4" noValidate>
              {resetSentMessage && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{resetSentMessage}</span>
                </div>
              )}
              <div>
                <label htmlFor="reset-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Account Email Address
                </label>
                <input
                  id="reset-email"
                  type="email"
                  required
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full h-11 px-3.5 rounded-xl bg-white/75 border border-[#16803C]/25 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setForgotPasswordOpen(false);
                    setErrorMessage(null);
                    setResetSentMessage(null);
                  }}
                  className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Back to Sign In
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-2"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Send Reset Link</span>
                </button>
              </div>
            </form>
          ) : effectiveMode === 'login' ? (
            <form onSubmit={(e) => void handleLoginSubmit(e)} className="mt-6 space-y-4" noValidate>
              <div>
                <label htmlFor="login-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Email Address
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full h-11 px-3.5 rounded-xl bg-white/75 border border-[#16803C]/25 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMessage(null);
                      setResetEmail(loginEmail);
                      setForgotPasswordOpen(true);
                    }}
                    className="text-[11px] font-semibold text-[#16803C] hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full h-11 pl-3.5 pr-11 rounded-xl bg-white/75 border border-[#16803C]/25 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((p) => !p)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-slate-500 hover:text-slate-800 rounded-lg"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-sm font-bold shadow-xs inline-flex items-center justify-center text-center gap-2 transition-colors mt-2"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{submitting ? 'Signing In...' : 'Sign In'}</span>
              </button>
            </form>
          ) : (
            <form onSubmit={(e) => void handleRegisterSubmit(e)} className="mt-6 space-y-4" noValidate>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="reg-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Full Name
                  </label>
                  <input
                    id="reg-name"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Enter your full name"
                    className="w-full h-11 px-3.5 rounded-xl bg-white/75 border border-[#16803C]/25 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label htmlFor="reg-phone" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Mobile Number (Pakistan)
                  </label>
                  <input
                    id="reg-phone"
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+92 300-0000000"
                    className="w-full h-11 px-3.5 rounded-xl bg-white/75 border border-[#16803C]/25 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="reg-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Email Address
                  </label>
                  <input
                    id="reg-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full h-11 px-3.5 rounded-xl bg-white/75 border border-[#16803C]/25 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label htmlFor="reg-area" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    City & Service Area
                  </label>
                  <input
                    id="reg-area"
                    type="text"
                    required
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    placeholder="Enter your area and city"
                    className="w-full h-11 px-3.5 rounded-xl bg-white/75 border border-[#16803C]/25 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>

              {/* Live GPS Address Auto-Fill & Optional Map Pin */}
              <div className="p-4 rounded-2xl fixnow-mint-glass space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-[#0D3B20] inline-flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[#16803C]" />
                      <span>Track Address Automatically</span>
                    </p>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      {gpsLocation
                        ? `Tracked at ${formatCoordinates(gpsLocation.lat, gpsLocation.lng)}`
                        : 'Auto-fill your area and street address using your live GPS location.'}
                    </p>
                  </div>
                  <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={() => setShowMapPicker((p) => !p)}
                      className="px-3 py-2 rounded-xl border-[1.5px] border-[#16803C] bg-white hover:bg-[#DCFCE7] text-xs font-semibold text-[#0D3B20] min-h-[42px] inline-flex items-center justify-center text-center"
                    >
                      {showMapPicker ? 'Hide Map' : 'Pin on Map'}
                    </button>
                    <button
                      type="button"
                      disabled={geo.status === 'locating' || trackingAddress}
                      onClick={() => void handleDetectGps()}
                      className="px-3.5 py-2 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs font-bold shadow-xs inline-flex items-center justify-center text-center gap-1.5 min-h-[42px]"
                    >
                      <LocateFixed className="w-3.5 h-3.5 shrink-0" />
                      <span>{geo.status === 'locating' || trackingAddress ? 'Tracking...' : 'Track Address'}</span>
                    </button>
                  </div>
                </div>

                {addressTrackNote && (
                  <p className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                    {addressTrackNote}
                  </p>
                )}

                {geo.error && (
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                    {geo.error}
                  </p>
                )}

                {showMapPicker && (
                  <LiveGpsMap
                    markers={regMarkers}
                    center={gpsLocation ? { lat: gpsLocation.lat, lng: gpsLocation.lng } : null}
                    heightClassName="h-[220px]"
                    interactivePinMode
                    onPickLocation={(coords) => {
                      setGpsLocation({
                        lat: coords.lat,
                        lng: coords.lng,
                        source: 'map_pin',
                        updatedAt: new Date().toISOString(),
                      });
                    }}
                  />
                )}
              </div>

              {(selectedRole === 'customer' || selectedRole === 'technician') && (
                <ProfilePictureUploader
                  compact
                  name={fullName}
                  imageUrl={profilePicture}
                  onChange={(nextUrl) => setProfilePicture(nextUrl ?? undefined)}
                  title="Profile Picture (Optional)"
                  subtitle={
                    selectedRole === 'technician'
                      ? 'Helps customers and administrators verify your identity.'
                      : 'Add a profile photo for your customer account.'
                  }
                />
              )}

              {selectedRole === 'customer' && (
                <div>
                  <label htmlFor="reg-address" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Home Address (Optional)
                  </label>
                  <input
                    id="reg-address"
                    type="text"
                    value={addressLine}
                    onChange={(e) => setAddressLine(e.target.value)}
                    placeholder="House, Street, Sector or Block"
                    className="w-full h-11 px-3.5 rounded-xl bg-white/75 border border-[#16803C]/25 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              )}

              {selectedRole === 'admin' && (
                <div>
                  <label htmlFor="reg-dept" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Department
                  </label>
                  <input
                    id="reg-dept"
                    type="text"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    placeholder="Operations & Quality"
                    className="w-full h-11 px-3.5 rounded-xl bg-white/75 border border-[#16803C]/25 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              )}

              {selectedRole === 'technician' && (
                <div className="space-y-4 pt-2 border-t border-white/60">
                  <div className="p-4 rounded-2xl fixnow-mint-glass space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-[#0B1B36] inline-flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-emerald-700" />
                          <span>CNIC Identity Security Verification</span>
                        </p>
                        <p className="text-[11px] text-slate-600 mt-0.5">
                          Required for Administrator review before you can accept customer repair jobs.
                        </p>
                      </div>
                    </div>

                    <div>
                      <label htmlFor="reg-cnic" className="block text-xs font-semibold text-slate-700 mb-1.5">
                        CNIC Number (13 Digits)
                      </label>
                      <div className="relative">
                        <IdCard className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          id="reg-cnic"
                          type="text"
                          inputMode="numeric"
                          required
                          value={cnicNumber}
                          onChange={(e) => setCnicNumber(formatCnicInput(e.target.value))}
                          placeholder="35202-1234567-1"
                          maxLength={15}
                          className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-[#16803C]/25 bg-white/80 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <span className="text-xs font-semibold text-slate-700">
                          CNIC Front Card Photo (Optional)
                        </span>
                        <div className="flex items-center gap-2 w-full sm:w-auto">
                          <input
                            ref={cnicFileInputRef}
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            onChange={(e) => void handleCnicImageUpload(e)}
                            className="sr-only"
                          />
                          <button
                            type="button"
                            onClick={() => cnicFileInputRef.current?.click()}
                            className="flex-1 sm:flex-initial px-3.5 py-2 rounded-xl bg-white/80 border border-white/75 hover:bg-white text-xs font-semibold text-slate-800 inline-flex items-center justify-center text-center gap-1.5 min-h-[40px]"
                          >
                            <Upload className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                            <span>{cnicImage ? 'Replace CNIC Photo' : 'Upload CNIC Photo'}</span>
                          </button>
                          {cnicImage && (
                            <button
                              type="button"
                              onClick={() => setCnicImage(undefined)}
                              className="px-3 py-2 rounded-xl border border-rose-200 bg-white/80 text-rose-700 text-xs font-semibold inline-flex items-center justify-center text-center gap-1.5 min-h-[40px]"
                            >
                              <Trash2 className="w-3.5 h-3.5 shrink-0" />
                              <span>Remove</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {cnicUploadError && (
                        <p className="text-[11px] text-rose-700">{cnicUploadError}</p>
                      )}

                      {cnicImage && (
                        <img
                          src={cnicImage}
                          alt="CNIC preview"
                          className="w-full max-h-36 object-contain rounded-xl border border-white/65 bg-white/75 p-1"
                        />
                      )}
                    </div>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-slate-700 mb-2">
                      Home Repair Categories
                    </p>
                    <div className="grid grid-cols-2 gap-2.5">
                      {HOME_SERVICE_CATEGORIES.map((cat) => {
                        const checked = categories.includes(cat.id);
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => toggleCategory(cat.id)}
                            className={`px-3 py-2.5 rounded-xl border text-center text-xs font-semibold transition-colors min-h-[48px] inline-flex items-center justify-center ${
                              checked
                                ? 'bg-[#DCFCE7]/80 border-[#16803C] text-[#0D3B20]'
                                : 'bg-white/65 border-white/70 text-[#143321] hover:bg-white/85'
                            }`}
                          >
                            {cat.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-slate-700 mb-2">
                      Specific Trade Skills
                    </p>
                    {availableSkillsForSelectedCategories.length === 0 ? (
                      <p className="text-xs text-slate-500">Select at least one category above.</p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {availableSkillsForSelectedCategories.map((skill) => {
                          const active = skills.includes(skill);
                          return (
                            <button
                              key={skill}
                              type="button"
                              onClick={() => toggleSkill(skill)}
                              className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors min-h-[38px] inline-flex items-center justify-center text-center ${
                                active
                                  ? 'bg-[#16803C] border-[#16803C] text-white'
                                  : 'bg-white/70 border-white/75 text-[#143321] hover:bg-[#DCFCE7]/70'
                              }`}
                            >
                              {skill}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="reg-exp" className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Experience (Years)
                      </label>
                      <input
                        id="reg-exp"
                        type="number"
                        min={0}
                        max={50}
                        value={experienceYears}
                        onChange={(e) => setExperienceYears(e.target.value)}
                        className="w-full h-11 px-3.5 rounded-xl bg-white/75 border border-[#16803C]/25 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                    <div>
                      <label htmlFor="reg-rate" className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Standard Visit Rate (PKR)
                      </label>
                      <input
                        id="reg-rate"
                        type="number"
                        min={500}
                        max={25000}
                        value={hourlyRate}
                        onChange={(e) => setHourlyRate(e.target.value)}
                        className="w-full h-11 px-3.5 rounded-xl bg-white/75 border border-[#16803C]/25 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="reg-bio" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Profile & CNIC Verification Note
                    </label>
                    <textarea
                      id="reg-bio"
                      rows={2}
                      value={bio}
                      onChange={(e) => setBio(e.target.value)}
                      placeholder="Brief overview of your residential repair experience."
                      className="w-full p-3 rounded-xl bg-white/75 border border-[#16803C]/25 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="reg-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Password
                  </label>
                  <input
                    id="reg-password"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    className="w-full h-11 px-3.5 rounded-xl bg-white/75 border border-[#16803C]/25 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label htmlFor="reg-confirm" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Confirm Password
                  </label>
                  <input
                    id="reg-confirm"
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full h-11 px-3.5 rounded-xl bg-white/75 border border-[#16803C]/25 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-sm font-bold shadow-xs inline-flex items-center justify-center text-center gap-2 transition-colors"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {submitting
                    ? 'Submitting...'
                    : selectedRole === 'technician'
                      ? 'Submit for CNIC Verification'
                      : selectedRole === 'admin'
                        ? 'Create Administrator Account'
                        : 'Create Customer Account'}
                </span>
              </button>
            </form>
          )}
        </section>
      </main>
    </div>
  );
};
