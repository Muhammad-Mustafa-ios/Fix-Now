import React from 'react';

interface FixNowGlobalBackgroundProps {
  className?: string;
}

/**
 * Renders the fixed, non-interactive official FixNow mint-green illustrated
 * background across all Customer, Technician, Admin, and Onboarding views.
 */
export const FixNowGlobalBackground: React.FC<FixNowGlobalBackgroundProps> = ({
  className = '',
}) => (
  <div
    aria-hidden="true"
    className={`fixnow-global-bg fixed inset-0 z-0 pointer-events-none select-none ${className}`.trim()}
  />
);
