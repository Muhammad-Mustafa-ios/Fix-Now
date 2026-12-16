/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { AuthProvider, useAuth } from './context/AuthContext';
import { FixNowGlobalBackground } from './components/FixNowGlobalBackground';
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
  const { currentUser } = useAuth();
  const [bootFinished, setBootFinished] = useState(false);
  const [screen, setScreen] = useState<Exclude<OnboardingScreen, 'splash'>>('welcome');
  const [selectedRole, setSelectedRole] = useState<UserRole>('customer');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');

  // Always present the clean opening loading screen on app launch
  if (!bootFinished) {
    return <SplashScreen onComplete={() => setBootFinished(true)} />;
  }

  // If authenticated, route directly to the role-specific workspace
  if (currentUser) {
    if (currentUser.role === 'customer') return <CustomerDashboard />;
    if (currentUser.role === 'technician') return <TechnicianDashboard />;
    return <AdminDashboard />;
  }

  if (screen === 'welcome') {
    return (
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
    );
  }

  if (screen === 'role_select') {
    return (
      <RoleSelectionScreen
        onBack={() => setScreen('welcome')}
        onSelectRole={(role, mode) => {
          setSelectedRole(role);
          setAuthMode(mode);
          setScreen(mode);
        }}
      />
    );
  }

  return (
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
