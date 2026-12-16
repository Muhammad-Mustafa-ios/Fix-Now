import React, { useEffect } from 'react';
import { FIXNOW_LOGO_SRC } from '../components/BrandMark';

interface SplashScreenProps {
  onComplete: () => void;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ onComplete }) => {
  useEffect(() => {
    const timer = window.setTimeout(() => {
      onComplete();
    }, 1300);
    return () => window.clearTimeout(timer);
  }, [onComplete]);

  return (
    <div
      className="min-h-screen bg-transparent flex items-center justify-center p-6"
      role="status"
      aria-live="polite"
      aria-label="Loading FixNow"
    >
      <div className="relative flex items-center justify-center w-36 h-36">
        {/* Circular Loading Ring */}
        <svg
          className="absolute inset-0 w-full h-full animate-spin"
          viewBox="0 0 100 100"
          fill="none"
          aria-hidden="true"
        >
          <circle
            cx="50"
            cy="50"
            r="45"
            stroke="rgba(22, 128, 60, 0.16)"
            strokeWidth="3.5"
          />
          <path
            d="M50 5 A45 45 0 0 1 95 50"
            stroke="#16803C"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
        </svg>

        {/* FixNow Transparent Logo */}
        <img
          src={FIXNOW_LOGO_SRC}
          alt="FixNow"
          className="w-24 h-12 object-contain select-none border-0 outline-none shadow-none bg-transparent"
        />
      </div>
    </div>
  );
};
