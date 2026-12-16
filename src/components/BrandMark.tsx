import React from 'react';

export const FIXNOW_TAGLINE = 'Reliable Services. Better Living';

export const FIXNOW_LOGO_SRC = '/assets/aistudio/Modern_Green_House_Swoosh_Logo__1__4cdf690d.png';

interface BrandMarkProps {
  variant?: 'dark' | 'light';
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
  taglineClassName?: string;
}

export const BrandMark: React.FC<BrandMarkProps> = ({
  variant = 'dark',
  size = 'md',
  showTagline = false,
  taglineClassName = '',
}) => {
  const logoFrameClass =
    size === 'lg'
      ? 'w-24 h-12'
      : size === 'sm'
        ? 'w-11 h-6 sm:w-12 sm:h-7'
        : 'w-16 h-8';
  const textSize =
    size === 'lg' ? 'text-2xl' : size === 'sm' ? 'text-base' : 'text-lg';
  const textColor = variant === 'light' ? 'text-white' : 'text-[#0D3B20]';
  const taglineColor = variant === 'light' ? 'text-emerald-200/90' : 'text-[#16803C]';
  const logoFilterClass =
    variant === 'light' ? 'drop-shadow-[0_1px_2px_rgba(255,255,255,0.28)]' : '';

  return (
    <div className={`inline-flex items-center ${size === 'sm' ? 'gap-2' : 'gap-2.5'} whitespace-nowrap shrink-0`}>
      <img
        src={FIXNOW_LOGO_SRC}
        alt=""
        aria-hidden="true"
        className={`${logoFrameClass} ${logoFilterClass} object-contain shrink-0 select-none pointer-events-none border-0 outline-none shadow-none bg-transparent`.trim()}
      />
      <div className="flex flex-col leading-tight">
        <span className={`font-display font-bold tracking-tight leading-none ${textSize} ${textColor}`}>
          FixNow
        </span>
        {showTagline && (
          <span
            className={`text-[10px] sm:text-[11px] font-semibold tracking-tight leading-none mt-1 ${taglineColor} ${taglineClassName}`.trim()}
          >
            {FIXNOW_TAGLINE}
          </span>
        )}
      </div>
    </div>
  );
};
