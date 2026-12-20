/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { Loader2 } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { FixNowGlobalBackground } from './components/FixNowGlobalBackground';
import { LocalStorageMigrationModal } from './components/LocalStorageMigrationModal';
import { PasswordUpdateCard } from './components/PasswordUpdateCard';
import { AdminDashboard } from './screens/AdminDashboard';
import { AuthScreens } from './screens/AuthScreens';
import { CustomerDashboard } from './screens/CustomerDashboard';
import { RoleSelectionScreen } from './screens/RoleSelectionScreen';
import { SplashScreen } from './screens/SplashScreen';
import { TechnicianDashboard } from './screens/TechnicianDashboard';
import { WelcomeScreen } from './screens/WelcomeScreen';
import { OnboardingScreen, UserRole } from './types/fixnow';

const GOOGLE_MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';

const FixNowRouter: React.FC = () => {
  const {
    currentUser,
    authLoading,
    workspaceLoading,
    workspaceError,
    logout,
    passwordRecoveryMode,
    clearPasswordRecoveryMode,
    emailVerificationNotice,
    dismissEmailVerificationNotice,
    migrationInspection,
    migrationOpen,
    setMigrationOpen,
    refreshMigrationInspection,
    refreshState,
  } = useAuth();
  const [bootFinished, setBootFinished] = useState(false);
  const [screen, setScreen] = useState<Exclude<OnboardingScreen, 'splash'>>('welcome');
  const [selectedRole, setSelectedRole] = useState<UserRole>('customer');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');

  // Always present the clean opening loading screen on app launch
  if (!bootFinished) {
    return <SplashScreen onComplete={() => setBootFinished(true)} />;
  }

  // Wait for Appwrite session restoration before rendering login or dashboard
  if (authLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 text-[#143321]">
        <Loader2 className="w-8 h-8 text-[#16803C] animate-spin" />
        <p className="text-xs font-semibold text-slate-600">Restoring FixNow cloud session...</p>
      </div>
    );
  }

  if (workspaceError && !currentUser) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 px-5 text-[#143321]">
        <p role="alert" className="max-w-md text-center text-sm text-rose-800">
          {workspaceError}
        </p>
        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={workspaceLoading}
            onClick={() => void refreshState()}
            className="min-h-[42px] px-5 py-2 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-sm font-semibold"
          >
            {workspaceLoading ? 'Retrying…' : 'Retry loading FixNow'}
          </button>
          <button
            type="button"
            onClick={() => void logout()}
            className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  // Email verification status banner triggered when returning from Appwrite verification link
  const verificationBanner = emailVerificationNotice ? (
    <div
      role="status"
      className={`sticky top-0 z-50 px-4 py-2.5 text-xs sm:text-sm flex items-center justify-center gap-3 border-b ${
        emailVerificationNotice.ok
          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
          : 'bg-rose-50 border-rose-200 text-rose-900'
      }`}
    >
      <span className="font-medium">{emailVerificationNotice.text}</span>
      <button
        type="button"
        onClick={dismissEmailVerificationNotice}
        className="font-bold underline shrink-0"
      >
        Dismiss
      </button>
    </div>
  ) : null;

  // Password recovery modal triggered when clicking Appwrite reset link
  const recoveryOverlay = passwordRecoveryMode ? (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Reset Account Password"
    >
      <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200 shadow-2xl p-6">
        <PasswordUpdateCard isRecoveryModal onDismiss={clearPasswordRecoveryMode} />
      </div>
    </div>
  ) : null;

  // If authenticated, route directly to the role-specific workspace
  if (currentUser) {
    return (
      <>
        {verificationBanner}
        {recoveryOverlay}
        {migrationInspection && (
          <LocalStorageMigrationModal
            open={migrationOpen}
            currentUser={currentUser}
            inspection={migrationInspection}
            onClose={() => setMigrationOpen(false)}
            onMigrated={async () => {
              await refreshState();
              await refreshMigrationInspection();
            }}
          />
        )}
        {currentUser.role === 'customer' ? (
          <CustomerDashboard />
        ) : currentUser.role === 'technician' ? (
          <TechnicianDashboard />
        ) : (
          <AdminDashboard />
        )}
      </>
    );
  }

  if (screen === 'welcome') {
    return (
      <>
        {verificationBanner}
        {recoveryOverlay}
        <WelcomeScreen
          onGetStarted={() => setScreen('role_select')}
          onQuickSignIn={() => {
            setAuthMode('login');
            setScreen('login');
          }}
          onQuickRoleAction={(role, mode) => {
            setSelectedRole(role);
            setAuthMode(mode);
            setScreen(mode);
          }}
        />
      </>
    );
  }

  if (screen === 'role_select') {
    return (
      <>
        {verificationBanner}
        {recoveryOverlay}
        <RoleSelectionScreen
          onBack={() => setScreen('welcome')}
          onSelectRole={(role, mode) => {
            setSelectedRole(role);
            setAuthMode(mode);
            setScreen(mode);
          }}
        />
      </>
    );
  }

  return (
    <>
      {verificationBanner}
      {recoveryOverlay}
      <AuthScreens
        mode={authMode}
        selectedRole={selectedRole}
        onChangeMode={(mode) => {
          setAuthMode(mode);
          setScreen(mode);
        }}
        onChangeRole={(role) => setSelectedRole(role)}
        onBack={() => setScreen('role_select')}
      />
    </>
  );
};

export default function App() {
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  useEffect(() => {
    const handleQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuota);
  }, []);

  const appTree = (
    <AuthProvider>
      <FixNowGlobalBackground />
      <div className="relative z-10 min-h-dvh flex flex-col">
        {quotaExceeded && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-950 hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}
        <FixNowRouter />
      </div>
    </AuthProvider>
  );

  if (!GOOGLE_MAPS_API_KEY) {
    return appTree;
  }

  return (
    <APIProvider
      apiKey={GOOGLE_MAPS_API_KEY}
      language="en"
      region="PK"
      libraries={['marker']}
    >
      {appTree}
    </APIProvider>
  );
}
