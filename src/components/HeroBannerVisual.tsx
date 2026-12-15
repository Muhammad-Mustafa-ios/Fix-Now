import React from 'react';

interface HeroBannerVisualProps {
  className?: string;
}

/**
 * Clean daylight house + emerald roof frame + FixNow technician illustration
 * designed to scale flexibly across mobile, tablet, and desktop banners.
 */
export const HeroBannerVisual: React.FC<HeroBannerVisualProps> = ({ className = '' }) => {
  return (
    <div className={`relative select-none ${className}`} aria-hidden="true">
      <svg
        viewBox="0 0 460 360"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-auto drop-shadow-xs"
      >
        <defs>
          <linearGradient id="skyWash" x1="0" y1="0" x2="460" y2="360" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#E6F1FB" stopOpacity="0" />
            <stop offset="55%" stopColor="#DCEBFB" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#CFE4F7" stopOpacity="0.85" />
          </linearGradient>
          <linearGradient id="houseFacade" x1="60" y1="120" x2="260" y2="320" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#E2E8F0" />
          </linearGradient>
          <linearGradient id="windowGlass" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#93C5FD" />
            <stop offset="100%" stopColor="#3B82F6" stopOpacity="0.45" />
          </linearGradient>
          <linearGradient id="poloNavy" x1="160" y1="190" x2="330" y2="355" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#13294B" />
            <stop offset="100%" stopColor="#0B1B36" />
          </linearGradient>
          <linearGradient id="skinTone" x1="210" y1="90" x2="280" y2="185" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#E9B48F" />
            <stop offset="100%" stopColor="#D79972" />
          </linearGradient>
          <linearGradient id="wrenchSteel" x1="145" y1="175" x2="195" y2="290" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F1F5F9" />
            <stop offset="50%" stopColor="#CBD5E1" />
            <stop offset="100%" stopColor="#94A3B8" />
          </linearGradient>
        </defs>

        {/* Soft daylight backdrop wash */}
        <rect x="20" y="18" width="420" height="330" rx="28" fill="url(#skyWash)" />

        {/* Subtle background residential house */}
        <g opacity="0.88">
          {/* Upper roof & second story */}
          <path d="M52 162L134 106L218 162H52Z" fill="#CBD5E1" />
          <rect x="66" y="162" width="138" height="145" rx="4" fill="url(#houseFacade)" stroke="#CBD5E1" strokeWidth="1.5" />
          {/* Side annex */}
          <rect x="28" y="205" width="44" height="102" rx="3" fill="#F1F5F9" stroke="#CBD5E1" strokeWidth="1.2" />
          {/* Modern sunlit windows */}
          <rect x="82" y="178" width="42" height="36" rx="4" fill="url(#windowGlass)" stroke="#94A3B8" strokeWidth="1.2" />
          <line x1="103" y1="178" x2="103" y2="214" stroke="#E2E8F0" strokeWidth="1.4" />
          <rect x="138" y="178" width="46" height="36" rx="4" fill="url(#windowGlass)" stroke="#94A3B8" strokeWidth="1.2" />
          <line x1="161" y1="178" x2="161" y2="214" stroke="#E2E8F0" strokeWidth="1.4" />
          <rect x="82" y="234" width="38" height="46" rx="4" fill="url(#windowGlass)" stroke="#94A3B8" strokeWidth="1.2" />
          {/* Warm lawn/shrub silhouettes */}
          <ellipse cx="76" cy="312" rx="54" ry="20" fill="#86EFAC" opacity="0.55" />
          <ellipse cx="145" cy="316" rx="64" ry="18" fill="#4ADE80" opacity="0.4" />
        </g>

        {/* Emerald house outline framing the technician */}
        <path
          d="M156 322V148L252 66L348 148V322"
          stroke="#10B981"
          strokeWidth="11"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M140 160L252 66L364 160"
          stroke="#059669"
          strokeWidth="11"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Emerald accent rays top right */}
        <path d="M366 64L384 44" stroke="#10B981" strokeWidth="7" strokeLinecap="round" />
        <path d="M380 86L406 78" stroke="#10B981" strokeWidth="7" strokeLinecap="round" />
        <path d="M382 108L402 112" stroke="#10B981" strokeWidth="7" strokeLinecap="round" />

        {/* Technician Illustration */}
        <g>
          {/* Neck */}
          <rect x="234" y="168" width="36" height="32" rx="14" fill="#D08E67" />

          {/* Shoulders & Navy FixNow Polo */}
          <path
            d="M168 342C168 242 184 198 252 198C320 198 336 242 336 342H168Z"
            fill="url(#poloNavy)"
          />
          {/* Polo Collar */}
          <path d="M225 198L252 224L279 198L267 190L252 206L237 190L225 198Z" fill="#1E3A66" />
          <path d="M248 219H256V238H248V219Z" fill="#0B1B36" />

          {/* FixNow chest emblem */}
          <g transform="translate(274, 232)">
            <path d="M10 0L19 7.5V16H1V7.5L10 0Z" stroke="#E2E8F0" strokeWidth="1.8" fill="none" />
            <path d="M7.5 11.5L10 9L12.5 11.5" stroke="#34D399" strokeWidth="1.6" strokeLinecap="round" />
            <text
              x="0"
              y="28"
              fill="#F8FAFC"
              fontSize="10"
              fontWeight="700"
              fontFamily="Plus Jakarta Sans, sans-serif"
            >
              FixNow
            </text>
          </g>

          {/* Left & Right Sleeves */}
          <path d="M174 224L145 274L185 288L198 245" fill="#13294B" />
          <path d="M330 224L357 272L318 288L306 245" fill="#13294B" />

          {/* Head */}
          <rect x="218" y="96" width="68" height="82" rx="34" fill="url(#skinTone)" />
          {/* Ears */}
          <ellipse cx="216" cy="136" rx="6" ry="10" fill="#D5956E" />
          <ellipse cx="288" cy="136" rx="6" ry="10" fill="#D5956E" />

          {/* Beard & Hairline */}
          <path
            d="M219 138C219 162 233 178 252 178C271 178 285 162 285 138V145C285 169 271 182 252 182C233 182 219 169 219 145V138Z"
            fill="#1E293B"
          />
          <path
            d="M225 152C232 170 242 175 252 175C262 175 272 170 279 152C274 161 264 166 252 166C240 166 230 161 225 152Z"
            fill="#0F172A"
            opacity="0.92"
          />
          {/* Eyebrows & Friendly Eyes */}
          <path d="M230 124C234 121 240 121 244 123" stroke="#0F172A" strokeWidth="2.8" strokeLinecap="round" />
          <path d="M260 123C264 121 270 121 274 124" stroke="#0F172A" strokeWidth="2.8" strokeLinecap="round" />
          <circle cx="238" cy="131" r="3.2" fill="#0F172A" />
          <circle cx="266" cy="131" r="3.2" fill="#0F172A" />
          {/* Nose */}
          <path d="M252 132V144C252 146 249 147 247 146" stroke="#BA7D59" strokeWidth="2.2" strokeLinecap="round" />
          {/* Warm Smile */}
          <path d="M240 155C245 162 259 162 264 155H240Z" fill="#FFFFFF" />

          {/* FixNow Navy Cap */}
          <path d="M215 110C215 84 231 68 252 68C273 68 289 84 289 110H215Z" fill="#0B1B36" />
          <path d="M210 110C226 102 278 102 294 110C280 116 224 116 210 110Z" fill="#1E3A66" />
          {/* Cap Emblem */}
          <rect x="243" y="79" width="18" height="16" rx="4" fill="#FFFFFF" fillOpacity="0.16" />
          <path d="M247 89L252 84.5L257 89V92.5H247V89Z" stroke="#FFFFFF" strokeWidth="1.6" fill="none" />

          {/* Folded Arms & Protective Work Gloves */}
          <path
            d="M168 272C168 258 184 252 204 256L294 274C308 277 316 289 312 302C308 315 294 321 280 318L182 296C170 293 168 284 168 272Z"
            fill="#DC9F77"
          />
          <path
            d="M336 270C336 256 320 250 300 254L210 274C196 277 188 289 192 302C196 315 210 321 224 318L322 294C334 291 336 282 336 270Z"
            fill="#E5AA83"
          />
          {/* Work Gloves */}
          <rect x="192" y="272" width="44" height="32" rx="12" fill="#475569" />
          <rect x="195" y="274" width="38" height="12" rx="6" fill="#64748B" />
          <rect x="266" y="272" width="44" height="32" rx="12" fill="#334155" />
          <rect x="269" y="274" width="38" height="12" rx="6" fill="#475569" />

          {/* Steel Wrench held in hand */}
          <g transform="rotate(-10 185 250)">
            <rect x="176" y="206" width="14" height="114" rx="6" fill="url(#wrenchSteel)" stroke="#64748B" strokeWidth="1.2" />
            <path
              d="M170 198C170 187 177 180 183 180C189 180 196 187 196 198C196 205 191 210 186 212H180C175 210 170 205 170 198Z"
              fill="url(#wrenchSteel)"
              stroke="#64748B"
              strokeWidth="1.2"
            />
            <path d="M179 180V194H187V180" fill="#E6F1FB" />
          </g>
        </g>

        {/* Soft bottom blend */}
        <rect x="0" y="328" width="460" height="32" fill="url(#skyWash)" />
      </svg>
    </div>
  );
};
