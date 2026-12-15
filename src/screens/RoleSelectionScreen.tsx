import React from 'react';
import { ArrowLeft, ArrowRight, Shield, UserCheck, Wrench } from 'lucide-react';
import { BrandMark } from '../components/BrandMark';
import { useAuth } from '../context/AuthContext';
import { UserRole } from '../types/fixnow';

interface RoleSelectionScreenProps {
  onSelectRole: (role: UserRole, mode: 'login' | 'register') => void;
  onBack: () => void;
}

const ROLE_CARDS: {
  role: UserRole;
  title: string;
  subtitle: string;
  capabilities: string[];
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    role: 'customer',
    title: 'Customer',
    subtitle: 'Pakistani homeowners & families',
    capabilities: [
      'Browse Electrical, Plumbing, Appliance & Carpentry services',
      'Compare technician rate offers & negotiate directly',
      'Approve PKR estimates before work begins',
    ],
    icon: UserCheck,
  },
  {
    role: 'technician',
    title: 'Technician',
    subtitle: 'CNIC-verified home repair specialists',
    capabilities: [
      'Manage Online, Busy, and Offline availability',
      'Send rate offers & negotiate on matched local jobs',
      'Submit final PKR estimates & progress logs',
    ],
    icon: Wrench,
  },
  {
    role: 'admin',
    title: 'Administrator',
    subtitle: 'Trust, CNIC verification & oversight',
    capabilities: [
      'Verify CNICs, suspend, or reactivate technicians',
      'Monitor urgent requests and active dispatches',
      'Audit platform metrics and reversible admin actions',
    ],
    icon: Shield,
  },
];

export const RoleSelectionScreen: React.FC<RoleSelectionScreenProps> = ({
  onSelectRole,
  onBack,
}) => {
  const { hasAdminAccount } = useAuth();

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="h-16 px-5 lg:px-10 bg-white border-b border-slate-200 flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 min-h-[44px] px-2 -ml-2"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>
        <BrandMark size="sm" />
        <div className="w-14" aria-hidden="true" />
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-5 py-8 lg:py-14 flex flex-col justify-center">
        <div className="max-w-2xl">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0B1B36] tracking-tight">
            Select your FixNow role
          </h1>
          <p className="text-sm sm:text-base text-slate-600 font-normal mt-2">
            Each role opens a dedicated workspace with real-time updates and trust safeguards.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mt-8">
          {ROLE_CARDS.map((card) => {
            const Icon = card.icon;
            const showAdminSetup = card.role === 'admin' && !hasAdminAccount;
            return (
              <div
                key={card.role}
                className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-col justify-between shadow-xs hover:border-emerald-600/50 transition-colors"
              >
                <div>
                  <div className="w-11 h-11 rounded-xl bg-[#0B1B36] text-emerald-300 flex items-center justify-center">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h2 className="font-display text-lg font-semibold text-slate-900 mt-4">
                    {card.title}
                  </h2>
                  <p className="text-xs sm:text-[13px] text-slate-500 font-normal mt-0.5">{card.subtitle}</p>

                  <ul className="mt-5 space-y-2.5 text-xs sm:text-[13px] text-slate-600 font-normal leading-relaxed">
                    {card.capabilities.map((cap) => (
                      <li key={cap} className="flex items-start gap-2">
                        <span className="text-emerald-700 font-bold" aria-hidden="true">·</span>
                        <span>{cap}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-6 pt-5 border-t border-slate-100 flex flex-col gap-2.5">
                  {card.role !== 'admin' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onSelectRole(card.role, 'login')}
                        className="w-full inline-flex items-center justify-center text-center gap-2 px-4 py-2.5 rounded-xl bg-[#0B1B36] hover:bg-[#13294b] text-white text-xs font-semibold transition-colors min-h-[44px]"
                      >
                        <span>Sign In as {card.title}</span>
                        <ArrowRight className="w-4 h-4 shrink-0" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onSelectRole(card.role, 'register')}
                        className="w-full inline-flex items-center justify-center text-center px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold transition-colors min-h-[44px]"
                      >
                        Create {card.title} Account
                      </button>
                    </>
                  ) : showAdminSetup ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onSelectRole('admin', 'register')}
                        className="w-full inline-flex items-center justify-center text-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors min-h-[44px]"
                      >
                        <span>Set Up Administrator Account</span>
                        <ArrowRight className="w-4 h-4 shrink-0" />
                      </button>
                      <p className="text-[11px] text-slate-500 text-center py-1">
                        First-time platform administrator setup
                      </p>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onSelectRole('admin', 'login')}
                        className="w-full inline-flex items-center justify-center text-center gap-2 px-4 py-2.5 rounded-xl bg-[#0B1B36] hover:bg-[#13294b] text-white text-xs font-semibold transition-colors min-h-[44px]"
                      >
                        <span>Sign In as Administrator</span>
                        <ArrowRight className="w-4 h-4 shrink-0" />
                      </button>
                      <p className="text-[11px] text-slate-400 text-center py-1">
                        Administrator account registered
                      </p>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </main>
    </div>
  );
};
