import React from 'react';
import { ServiceCategoryId } from '../types/fixnow';

interface CategoryIllustrationProps {
  categoryId: ServiceCategoryId;
  className?: string;
  shape?: 'square' | 'circle';
}

export const CategoryIllustration: React.FC<CategoryIllustrationProps> = ({
  categoryId,
  className = 'w-12 h-12',
  shape = 'square',
}) => {
  const radiusClass = shape === 'circle' ? 'rounded-full' : 'rounded-2xl';

  if (categoryId === 'electrical') {
    return (
      <div
        className={`${className} ${radiusClass} bg-gradient-to-br from-[#0B1B36] to-[#13294b] text-emerald-300 flex items-center justify-center shrink-0`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 32 32" className="w-6 h-6" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path
            d="M17.5 4.5L8.5 17.5H16L14.5 27.5L23.5 14.5H16L17.5 4.5Z"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    );
  }

  if (categoryId === 'plumbing') {
    return (
      <div
        className={`${className} ${radiusClass} bg-gradient-to-br from-emerald-800 to-emerald-600 text-white flex items-center justify-center shrink-0`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 32 32" className="w-6 h-6" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path
            d="M16 5C16 5 9 13.4 9 18.8C9 22.7765 12.134 26 16 26C19.866 26 23 22.7765 23 18.8C23 13.4 16 5 16 5Z"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M13 19.5C13 21.1569 14.3431 22.5 16 22.5"
            stroke="#A7F3D0"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </div>
    );
  }

  if (categoryId === 'appliance') {
    return (
      <div
        className={`${className} ${radiusClass} bg-gradient-to-br from-sky-900 to-cyan-700 text-white flex items-center justify-center shrink-0`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 32 32" className="w-6 h-6" fill="none" xmlns="http://www.w3.org/2000/svg">
          <rect
            x="5"
            y="7"
            width="22"
            height="12"
            rx="3"
            stroke="currentColor"
            strokeWidth="2"
          />
          <path d="M9 15H23" stroke="#BAE6FD" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M11 22.5C11 24 10 25 9 25.5" stroke="#BAE6FD" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M16 22.5V26" stroke="#BAE6FD" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M21 22.5C21 24 22 25 23 25.5" stroke="#BAE6FD" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      </div>
    );
  }

  return (
    <div
      className={`${className} ${radiusClass} bg-gradient-to-br from-amber-800 to-amber-600 text-white flex items-center justify-center shrink-0`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 32 32" className="w-6 h-6" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path
          d="M9 23L21 11M18 8L24 14L20.5 17.5L14.5 11.5L18 8Z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M7 25L10.5 21.5" stroke="#FDE68A" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
    </div>
  );
};
