import React, { useState } from 'react';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { BrandMark, FIXNOW_TAGLINE } from '../components/BrandMark';
import { HeroBannerVisual } from '../components/HeroBannerVisual';
import { UserRole } from '../types/fixnow';

const HERO_BANNER_SRC = '/assets/aistudio/Modern_Home_Services_Hero_Banner__1__89cb5c4d.png';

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
    <div className="min-h-dvh w-full overflow-x-hidden flex flex-col bg-transparent text-[#0D3B20]">
      {/* Minimal Centered Top Header */}
      <header className="w-full max-w-2xl mx-auto px-5 sm:px-8 pt-6 pb-3 sm:pt-8 sm:pb-4 flex items-center justify-center shrink-0">
        <BrandMark size="md" showTagline />
      </header>

      {/* Main Centered Welcome Composition */}
      <main className="flex-1 w-full max-w-2xl mx-auto px-5 sm:px-8 pt-2 pb-6 sm:py-6 flex flex-col items-center justify-between sm:justify-center text-center">
        <div className="w-full max-w-[460px] mx-auto flex flex-col items-center px-2 py-4 sm:px-4 sm:py-6">
          {/* Hero Transparent Home Services Illustration */}
          <div className="relative w-full max-w-[320px] min-[390px]:max-w-[360px] sm:max-w-[440px] md:max-w-[480px] mx-auto flex items-center justify-center">
            {heroImgFailed ? (
              <HeroBannerVisual className="w-full max-w-[300px] sm:max-w-[360px] h-auto" />
            ) : (
              <img
                src={HERO_BANNER_SRC}
                alt="FixNow modern home services illustration with tools, location pin, electrical, plumbing, painting, and cleaning icons"
                onError={() => setHeroImgFailed(true)}
                className="block w-full max-h-[26dvh] min-[390px]:max-h-[28dvh] sm:max-h-[270px] h-auto object-contain mx-auto select-none border-0 outline-none shadow-none bg-transparent"
              />
            )}
          </div>

          {/* Heading & Description */}
          <div className="mt-4 sm:mt-5 w-full max-w-[380px] sm:max-w-[420px] mx-auto flex flex-col items-center text-center">
            <h1 className="font-display text-[26px] sm:text-4xl font-bold text-[#0D3B20] tracking-tight leading-[1.15] text-balance">
              Home Services,
              <br />
              Made Simple.
            </h1>

            <p className="mt-3 text-[14px] sm:text-base text-[#143321] font-normal leading-relaxed max-w-[34ch] mx-auto">
              Find trusted professionals for all your home needs. Book easily, track your service and get things done.
            </p>
          </div>

          {/* Consistent Full-Width Primary & Secondary Buttons */}
          <div className="mt-6 w-full max-w-[360px] sm:max-w-[380px] mx-auto flex flex-col gap-3">
            <button
              type="button"
              onClick={() => onQuickRoleAction('customer', 'register')}
              className="w-full h-[50px] px-5 rounded-2xl border-[1.5px] border-transparent bg-[#16803C] hover:bg-[#11662F] active:scale-[0.99] text-white text-[15px] font-bold inline-flex items-center justify-center text-center gap-2 shadow-sm shadow-emerald-950/15 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16803C] focus-visible:ring-offset-2"
            >
              <span className="whitespace-nowrap">Explore Home Services</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>

            <button
              type="button"
              onClick={onGetStarted}
              className="w-full h-[50px] px-5 rounded-2xl border-[1.5px] border-[#16803C] bg-white hover:bg-[#DCFCE7] active:scale-[0.99] text-[#0D3B20] text-[15px] font-semibold inline-flex items-center justify-center text-center transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16803C] focus-visible:ring-offset-2"
            >
              <span className="whitespace-nowrap">Sign In / Choose Role</span>
            </button>
          </div>
        </div>

        {/* Bottom Tagline */}
        <p className="mt-5 sm:mt-6 pb-[max(0.5rem,env(safe-area-inset-bottom))] px-4 py-1.5 rounded-full fixnow-mint-glass inline-flex items-center justify-center gap-1.5 text-xs sm:text-[13px] font-semibold text-[#0D3B20] shrink-0">
          <ShieldCheck className="w-3.5 h-3.5 text-[#16803C] shrink-0" aria-hidden="true" />
          <span>{FIXNOW_TAGLINE}</span>
        </p>
      </main>
    </div>
  );
};
