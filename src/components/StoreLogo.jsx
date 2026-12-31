import { useState, useEffect } from 'react';
import { useBranding } from '../context/BrandingContext';
import defaultLogo from '../assets/store-logo.png';

const SIZE_CLASSES = {
  sm: 'w-10 h-10 rounded-xl',
  md: 'w-14 h-14 rounded-2xl',
  lg: 'w-20 h-20 rounded-3xl',
};

function FallbackLogoSvg({ className }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label="شعار السوبيرات الافتراضي"
    >
      <rect width="64" height="64" rx="16" className="fill-emerald-600 dark:fill-emerald-500" />
      <path
        d="M14 25L18.5 15H45.5L50 25"
        stroke="white"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M14 25C14 28.3137 16.6863 31 20 31C23.3137 31 26 28.3137 26 25C26 28.3137 28.6863 31 32 31C35.3137 31 38 28.3137 38 25C38 28.3137 40.6863 31 44 31C47.3137 31 50 28.3137 50 25"
        stroke="white"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M18 31V47C18 48.1046 18.8954 49 20 49H44C45.1046 49 46 48.1046 46 47V31"
        stroke="white"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="27" y="37" width="10" height="12" rx="2" className="fill-amber-400" />
    </svg>
  );
}

/**
 * Reusable dynamic store logo reading from settings/branding (cached locally)
 * with bundled store-logo.png default and SVG fallback on image error.
 */
export function StoreLogo({
  size = 'md',
  showName = false,
  subtitle = '',
  className = '',
  logoOverride = null,
  nameOverride = null,
}) {
  const { storeName, logoBase64 } = useBranding();
  const [imgFailed, setImgFailed] = useState(false);

  const effectiveLogo = logoOverride !== null ? logoOverride : logoBase64;
  const effectiveName = nameOverride !== null ? nameOverride : storeName;
  const imageSrc = effectiveLogo || defaultLogo;

  useEffect(() => {
    setImgFailed(false);
  }, [imageSrc]);

  const boxSize = SIZE_CLASSES[size] || SIZE_CLASSES.md;

  return (
    <div className={`inline-flex items-center gap-3 ${className}`}>
      <div
        className={`${boxSize} shrink-0 overflow-hidden shadow-sm ring-1 ring-slate-200 dark:ring-slate-700 bg-slate-900 flex items-center justify-center`}
      >
        {!imgFailed ? (
          <img
            src={imageSrc}
            alt={`شعار ${effectiveName}`}
            className="w-full h-full object-cover"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <FallbackLogoSvg className="w-full h-full" />
        )}
      </div>

      {showName && (
        <div className="min-w-0 text-start">
          <p className="font-extrabold text-slate-900 dark:text-slate-50 truncate leading-tight">
            {effectiveName}
          </p>
          {subtitle && (
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {subtitle}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
