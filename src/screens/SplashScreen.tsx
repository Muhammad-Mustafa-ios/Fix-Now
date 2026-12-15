import React, { useEffect } from 'react';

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
      className="min-h-screen bg-[#0B1B36] flex items-center justify-center p-6"
      role="status"
      aria-live="polite"
      aria-label="Loading FixNow"
    >
      <div className="relative flex items-center justify-center w-28 h-28">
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
            r="44"
            stroke="rgba(255, 255, 255, 0.12)"
            strokeWidth="4"
          />
          <path
            d="M50 6 A44 44 0 0 1 94 50"
            stroke="#34D399"
            strokeWidth="4"
            strokeLinecap="round"
          />
        </svg>

        {/* FixNow App Icon Only */}
        <div className="w-16 h-16 rounded-2xl bg-[#061024] border border-emerald-400/35 flex items-center justify-center shadow-lg">
          <svg
            viewBox="0 0 28 28"
            className="w-8 h-8"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <path
              d="M4.5 13L14 5L23.5 13"
              stroke="#34D399"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M7.5 11.5V21.5C7.5 22.0523 7.94772 22.5 8.5 22.5H19.5C20.0523 22.5 20.5 22.0523 20.5 21.5V11.5"
              stroke="#FFFFFF"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M15.2 12.2L12.4 16.4H15.6L13 20.3"
              stroke="#34D399"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </div>
    </div>
  );
};
