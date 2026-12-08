import { BRAND } from '../../lib/brand.js';

// The StrideQI mark: a pulse line that climbs as it moves forward.
export function BrandMark({ size = 44, className = '' }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      role="img"
      aria-label={`${BRAND.name} logo`}
      className={`shrink-0 ${className}`}
    >
      <rect width="32" height="32" rx="8" fill="#087f73" />
      <polyline
        points="5,22 10,22 12.5,17 15.5,24 18.5,13 21,18 23,18 27,9"
        fill="none"
        stroke="#ffffff"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <polyline
        points="23.2,9 27,9 27,12.8"
        fill="none"
        stroke="#7fe0cf"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// "Stride" with "QI" in the accent colour.
export function BrandName({ accent = 'text-[#7fe0cf]', className = '' }) {
  return (
    <span className={className}>
      Stride<span className={accent}>QI</span>
    </span>
  );
}
