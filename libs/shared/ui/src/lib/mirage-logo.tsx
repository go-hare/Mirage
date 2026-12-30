import { useId } from 'react';

export interface MirageLogoProps {
  readonly className?: string;
}

export function MirageLogo({ className }: MirageLogoProps) {
  const uid = useId().replace(/:/g, '');
  const bgId = `${uid}-bg`;
  const tintId = `${uid}-tint`;
  const peachId = `${uid}-peach`;
  const shadowId = `${uid}-shadow`;
  const frontId = `${uid}-front`;
  const sheenId = `${uid}-sheen`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 512 512"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="50%" stopColor="#F1F4FF" />
          <stop offset="100%" stopColor="#FBEFF5" />
        </linearGradient>
        <radialGradient id={tintId} cx="82%" cy="18%" r="55%">
          <stop offset="0%" stopColor="#C7D2FE" stopOpacity="0.48" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={peachId} cx="16%" cy="84%" r="50%">
          <stop offset="0%" stopColor="#FED7AA" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
        <linearGradient
          id={shadowId}
          x1="120"
          y1="120"
          x2="400"
          y2="380"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.56" />
          <stop offset="100%" stopColor="#818CF8" stopOpacity="0.44" />
        </linearGradient>
        <linearGradient
          id={frontId}
          x1="112"
          y1="140"
          x2="400"
          y2="365"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#2563EB" />
          <stop offset="55%" stopColor="#3B82F6" />
          <stop offset="100%" stopColor="#4F46E5" />
        </linearGradient>
        <linearGradient
          id={sheenId}
          x1="120"
          y1="130"
          x2="380"
          y2="280"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.34" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.06" />
        </linearGradient>
      </defs>

      <rect x="12" y="12" width="488" height="488" rx="112" fill={`url(#${bgId})`} />
      <rect x="12" y="12" width="488" height="488" rx="112" fill={`url(#${tintId})`} />
      <rect x="12" y="12" width="488" height="488" rx="112" fill={`url(#${peachId})`} />
      <rect
        x="13.5"
        y="13.5"
        width="485"
        height="485"
        rx="110.5"
        fill="none"
        stroke="#D5E0F7"
        strokeWidth="3"
      />

      <path
        d="M126 356V190C126 166 155 154 172 171L256 255L340 171C357 154 386 166 386 190V356"
        fill="none"
        stroke={`url(#${shadowId})`}
        strokeWidth="56"
        strokeLinecap="round"
        strokeLinejoin="round"
        transform="translate(18, -28)"
      />
      <path
        d="M118 366V200C118 176 147 164 164 181L248 265L332 181C349 164 378 176 378 200V366"
        fill="none"
        stroke={`url(#${frontId})`}
        strokeWidth="56"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M118 310V200C118 176 147 164 164 181L248 265L332 181C349 164 378 176 378 200V310"
        fill="none"
        stroke={`url(#${sheenId})`}
        strokeWidth="16"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
