import type { ScryfallCard } from '../types/card';
import type { CardFinish } from '../types/list';

export function parseUsdToCents(
  value: string | null | undefined,
): number | null {
  if (value == null) return null;

  const trimmed = value.trim();
  if (!trimmed) return null;

  const amount = Number(trimmed);
  if (!Number.isFinite(amount)) return null;

  return Math.round(amount * 100);
}

const currencyFormatters = new Map<string, Intl.NumberFormat>();

function getCurrencyFormatter(locale: string, currency: string) {
  const key = `${locale}:${currency}`;
  let formatter = currencyFormatters.get(key);

  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      currencyDisplay: 'symbol',
    });
    currencyFormatters.set(key, formatter);
  }

  return formatter;
}

export function formatCurrencyCents(
  cents: number | null,
  currency: 'USD' | 'BRL',
  locale: string,
): string {
  if (cents == null) return '—';

  return getCurrencyFormatter(locale, currency).format(cents / 100);
}

export function formatUsdCents(cents: number | null, locale: string): string {
  return formatCurrencyCents(cents, 'USD', locale);
}

export function formatBrlCents(cents: number | null, locale: string): string {
  return formatCurrencyCents(cents, 'BRL', locale);
}

export function convertUsdCentsToBrlCents(
  usdCents: number,
  rateMicros: number,
): number {
  return Math.round((usdCents * rateMicros) / 1_000_000);
}

export function convertBrlCentsToUsdCents(
  brlCents: number,
  rateMicros: number,
): number {
  if (rateMicros <= 0) return 0;

  return Math.round((brlCents * 1_000_000) / rateMicros);
}

export function formatRateMicros(rateMicros: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
  }).format(rateMicros / 1_000_000);
}

export function formatRateDate(
  rateDate: string | null,
  locale: string,
): string | null {
  if (!rateDate) return null;

  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(rateDate);
  if (!match) return null;

  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  );

  return new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: '2-digit',
  }).format(date);
}

export function getUsdPriceForFinish(
  card: ScryfallCard,
  finish: CardFinish,
): string | null {
  const prices: Record<CardFinish, string | null> = {
    normal: card.prices.usd,
    foil: card.prices.usd_foil,
    etched: card.prices.usd_etched,
  };

  return prices[finish];
}

export function getUsdPriceCentsForFinish(
  card: ScryfallCard,
  finish: CardFinish,
): number | null {
  return parseUsdToCents(getUsdPriceForFinish(card, finish));
}
