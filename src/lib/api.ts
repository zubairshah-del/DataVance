let authToken: string | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export async function apiFetch<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text };
  }

  if (!res.ok) {
    throw new Error(
      typeof data.error === 'string' && data.error
        ? data.error
        : `Request failed with HTTP ${res.status}`
    );
  }
  return data as T;
}

export interface CurrencyOption {
  code: string;
  label: string;
  symbol: string;
  locale: string;
}

export const SUPPORTED_CURRENCIES: CurrencyOption[] = [
  { code: 'USD', label: 'US Dollar (USD)', symbol: '$', locale: 'en-US' },
  { code: 'EUR', label: 'Euro (EUR)', symbol: '€', locale: 'en-IE' },
  { code: 'GBP', label: 'British Pound (GBP)', symbol: '£', locale: 'en-GB' },
  { code: 'PKR', label: 'Pakistani Rupee (PKR)', symbol: 'Rs', locale: 'en-PK' },
  { code: 'AED', label: 'UAE Dirham (AED)', symbol: 'AED', locale: 'en-AE' },
  { code: 'SAR', label: 'Saudi Riyal (SAR)', symbol: 'SAR', locale: 'en-SA' },
  { code: 'INR', label: 'Indian Rupee (INR)', symbol: '₹', locale: 'en-IN' },
  { code: 'JPY', label: 'Japanese Yen (JPY)', symbol: '¥', locale: 'ja-JP' },
  { code: 'CNY', label: 'Chinese Yuan (CNY)', symbol: '¥', locale: 'zh-CN' },
  { code: 'CAD', label: 'Canadian Dollar (CAD)', symbol: 'CA$', locale: 'en-CA' },
  { code: 'AUD', label: 'Australian Dollar (AUD)', symbol: 'A$', locale: 'en-AU' },
  { code: 'CHF', label: 'Swiss Franc (CHF)', symbol: 'CHF', locale: 'de-CH' },
  { code: 'SGD', label: 'Singapore Dollar (SGD)', symbol: 'S$', locale: 'en-SG' },
  { code: 'MYR', label: 'Malaysian Ringgit (MYR)', symbol: 'RM', locale: 'ms-MY' },
  { code: 'TRY', label: 'Turkish Lira (TRY)', symbol: '₺', locale: 'tr-TR' },
];

const CURRENCY_STORAGE_KEY = 'datavance_currency';

let activeCurrency = (() => {
  try {
    return (typeof localStorage !== 'undefined' && localStorage.getItem(CURRENCY_STORAGE_KEY)) || 'USD';
  } catch {
    return 'USD';
  }
})();

export function setWorkspaceCurrency(code: string) {
  const normalized = (code || 'USD').toUpperCase();
  activeCurrency = normalized;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CURRENCY_STORAGE_KEY, normalized);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function getWorkspaceCurrency(): string {
  return activeCurrency;
}

export function getCurrencyMeta(code = activeCurrency): CurrencyOption {
  return (
    SUPPORTED_CURRENCIES.find((c) => c.code === code) ?? {
      code,
      label: code,
      symbol: code,
      locale: 'en-US',
    }
  );
}

export function formatMetricValue(
  val: number | string | null | undefined,
  format: 'currency' | 'percent' | 'number' | 'integer' = 'number',
  currencyCode?: string
): string {
  if (val === null || val === undefined || val === '') return '—';
  const num = Number(val);
  if (!Number.isFinite(num)) return String(val);
  const meta = getCurrencyMeta(currencyCode || activeCurrency);
  if (format === 'currency') {
    const isZeroDecimal = meta.code === 'JPY' || meta.code === 'PKR';
    return new Intl.NumberFormat(meta.locale, {
      style: 'currency',
      currency: meta.code,
      maximumFractionDigits: isZeroDecimal || Math.abs(num) >= 1000 ? 0 : 2,
    }).format(num);
  }
  if (format === 'percent') {
    return `${(num * 100).toFixed(1)}%`;
  }
  if (format === 'integer') {
    return new Intl.NumberFormat(meta.locale, { maximumFractionDigits: 0 }).format(num);
  }
  return new Intl.NumberFormat(meta.locale, { maximumFractionDigits: 2 }).format(num);
}
