import React, { useState } from 'react';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import welcomeTeamIllustration from '../assets/images/fixnow_welcome_team_1797350718310.jpg';
import { BrandMark } from '../components/BrandMark';
import { HeroBannerVisual } from '../components/HeroBannerVisual';
import { UserRole } from '../types/fixnow';

interface WelcomeScreenProps {
  onGetStarted: () => void;
  onQuickSignIn: () => void;
  onQuickRoleAction: (role: UserRole, mode: 'login' | 'register') => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  onGetStarted,
  onQuickRoleAction,
}) => {
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  return (
    <div className="min-h-dvh w-full overflow-x-hidden flex flex-col bg-[linear-gradient(180deg,#FAFBF8_0%,#F0F8F3_46%,#FAFBF8_100%)] text-[#0D3B26]">
      {/* Minimal Centered Top Header */}
      <header className="w-full max-w-2xl mx-auto px-5 sm:px-8 pt-6 pb-3 sm:pt-8 sm:pb-4 flex items-center justify-center shrink-0">
        <BrandMark size="md" />
      </header>

      {/* Main Centered Welcome Composition */}
      <main className="flex-1 w-full max-w-2xl mx-auto px-5 sm:px-8 pt-2 pb-6 sm:py-6 flex flex-col items-center justify-between sm:justify-center text-center">
        <div className="w-full flex flex-col items-center">
          {/* Hero Technician Team Illustration */}
          <div className="relative w-full max-w-[330px] sm:max-w-[440px] md:max-w-[480px] mx-auto flex items-center justify-center overflow-hidden">
            {/* Soft radial mint glow blended into background */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(16,185,129,0.12)_0%,rgba(240,248,243,0)_72%)]"
            />

            {heroImgFailed ? (
              <HeroBannerVisual className="w-full max-w-[320px] sm:max-w-[400px] h-auto" />
            ) : (
              <img
                src={welcomeTeamIllustration}
                alt="FixNow verified home service technicians for electrical, plumbing, AC, and appliance repair"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="relative block w-auto max-w-full max-h-[34dvh] sm:max-h-[380px] h-auto object-contain mx-auto select-none mix-blend-multiply [mask-image:radial-gradient(ellipse_88%_86%_at_50%_47%,black_68%,transparent_100%)]"
              />
            )}
          </div>

          {/* Heading & Description */}
          <div className="mt-4 sm:mt-6 w-full max-w-[380px] sm:max-w-[420px] mx-auto flex flex-col items-center text-center">
            <h1 className="font-display text-[27px] sm:text-4xl font-bold text-[#0D3B26] tracking-tight leading-[1.15] text-balance">
              Home Services,
              <br />
              Made Simple.
            </h1>

            <p className="mt-3 sm:mt-3.5 text-[14.5px] sm:text-base text-slate-600 font-normal leading-relaxed max-w-[34ch] mx-auto">
              Find trusted professionals for all your home needs. Book easily, track your service and get things done.
            </p>
          </div>

          {/* Consistent Full-Width Primary & Secondary Buttons */}
          <div className="mt-6 sm:mt-7 w-full max-w-[360px] sm:max-w-[400px] mx-auto flex flex-col gap-3">
            <button
              type="button"
              onClick={() => onQuickRoleAction('customer', 'register')}
              className="w-full h-[50px] px-5 rounded-2xl border-[1.5px] border-transparent bg-[#0F7A4D] hover:bg-[#0B633E] active:scale-[0.99] text-white text-[15px] font-bold inline-flex items-center justify-center text-center gap-2 shadow-sm shadow-emerald-950/10 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F7A4D] focus-visible:ring-offset-2"
            >
              <span className="whitespace-nowrap">Explore Home Services</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>

            <button
              type="button"
              onClick={onGetStarted}
              className="w-full h-[50px] px-5 rounded-2xl border-[1.5px] border-[#0F7A4D] bg-white/95 hover:bg-emerald-50/70 active:scale-[0.99] text-[#0D3B26] text-[15px] font-semibold inline-flex items-center justify-center text-center transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F7A4D] focus-visible:ring-offset-2"
            >
              <span className="whitespace-nowrap">Sign In / Choose Role</span>
            </button>
          </div>
        </div>

        {/* Bottom Trust Message */}
        <p className="mt-6 sm:mt-7 pb-[max(0.5rem,env(safe-area-inset-bottom))] inline-flex items-center justify-center gap-1.5 text-xs sm:text-[13px] font-medium text-[#1F513B]/85 shrink-0">
          <ShieldCheck className="w-3.5 h-3.5 text-[#0F7A4D] shrink-0" aria-hidden="true" />
          <span>Trusted Professionals • Reliable Service</span>
        </p>
      </main>
    </div>
  );
};
