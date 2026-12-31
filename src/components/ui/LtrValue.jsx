import { APP_CONFIG, formatAmount } from '../../config/appConfig';

/**
 * Displays a monetary amount in Algerian Dinar (دج) with isolated dir="ltr"
 * around the numeric value so signs and decimals never invert in RTL layouts.
 */
export function MoneyAmount({ amount, className = '', showSign = false }) {
  const num = Number(amount) || 0;
  const prefix = showSign && num > 0 ? '+' : '';
  const formatted = `${prefix}${formatAmount(num)}`;

  return (
    <span className={`inline-flex items-baseline gap-1 font-bold tabular-nums ${className}`}>
      <span dir="ltr" className="inline-block">
        {formatted}
      </span>
      <span className="text-[0.82em] font-semibold opacity-85">{APP_CONFIG.CURRENCY}</span>
    </span>
  );
}

/**
 * Displays phone numbers or identifiers in isolated dir="ltr".
 */
export function PhoneNumber({ value, className = '' }) {
  if (!value) return null;
  return (
    <span dir="ltr" className={`inline-block tabular-nums ${className}`}>
      {value}
    </span>
  );
}
