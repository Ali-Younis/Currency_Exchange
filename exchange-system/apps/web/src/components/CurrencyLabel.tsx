'use client';

/**
 * CurrencyLabel — single source of truth for how a currency is displayed
 * across all pages (The Safe, Dashboard, Reports, Exchange Rates, etc.).
 *
 * Format:  [flag]  GBP  (British Pound)
 *
 * Flags are local SVG images (public/flags/<country>.svg), NOT emoji:
 * Windows does not render flag emoji and shows the country letters
 * instead (e.g. "GB"), which is what this replaces.
 */

import { useState } from 'react';

export function FlagIcon({
  countryCode,
  size = 'md',
}: {
  countryCode?: string | null;
  size?: 'sm' | 'md' | 'lg';
}) {
  const [failed, setFailed] = useState(false);
  if (!countryCode || countryCode.length !== 2 || failed) return null;
  const cls =
    size === 'lg' ? 'h-6 w-9' : size === 'sm' ? 'h-3.5 w-5' : 'h-[18px] w-7';
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/flags/${countryCode.toLowerCase()}.svg`}
      alt=""
      aria-hidden="true"
      onError={() => setFailed(true)}
      className={`${cls} inline-block shrink-0 rounded-[2px] border border-gray-200 object-cover`}
    />
  );
}

interface CurrencyLabelProps {
  code: string;
  nameEn: string;
  countryCode?: string | null;
  flagSize?: 'sm' | 'md' | 'lg';
}

export function CurrencyLabel({
  code,
  nameEn,
  countryCode,
  flagSize = 'md',
}: CurrencyLabelProps) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <FlagIcon countryCode={countryCode} size={flagSize} />
      <span className="font-bold">{code}</span>
      <span className="text-gray-500 text-xs">({nameEn})</span>
    </span>
  );
}
