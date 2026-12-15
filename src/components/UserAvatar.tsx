import React from 'react';

interface UserAvatarProps {
  name: string;
  imageUrl?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  variant?: 'light' | 'dark';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps['size']>, string> = {
  xs: 'w-7 h-7 text-[10px]',
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-xs',
  lg: 'w-14 h-14 text-sm',
  xl: 'w-20 h-20 text-lg',
};

export const UserAvatar: React.FC<UserAvatarProps> = ({
  name,
  imageUrl,
  size = 'md',
  variant = 'light',
  className = '',
}) => {
  const initials = name
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

  const fallbackColors =
    variant === 'dark'
      ? 'bg-emerald-600/25 border border-emerald-400/35 text-emerald-200'
      : 'bg-[#0B1B36]/10 border border-slate-200 text-[#0B1B36]';

  if (imageUrl) {
    return (
      <img
        src={imageUrl}
        alt={name}
        className={`${SIZE_CLASSES[size]} rounded-full object-cover border border-slate-200 shrink-0 bg-white ${className}`}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`${SIZE_CLASSES[size]} ${fallbackColors} rounded-full flex items-center justify-center font-bold shrink-0 select-none ${className}`}
    >
      {initials || 'FN'}
    </div>
  );
};
