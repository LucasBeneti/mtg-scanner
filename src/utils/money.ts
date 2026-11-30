import type { ScryfallCard } from '../types/card';
import type { CardFinish } from '../types/list';

/**
 * Converte um preço em string da Scryfall (ex.: "0.35") para centavos.
 * Retorna null quando o preço não está disponível ou é inválido.
 */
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

/** Formatters de moeda são caros: cacheia por locale + moeda. */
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

/**
 * Formata centavos na moeda informada, seguindo o locale ativo:
 * pt-BR → "US$ 1.234,56"; en-US → "$1,234.56".
 */
export function formatCurrencyCents(
  cents: number | null,
  currency: 'USD' | 'BRL',
  locale: string,
): string {
  if (cents == null) return '—';

  return getCurrencyFormatter(locale, currency).format(cents / 100);
}

/**
 * Formata centavos em USD no padrão do locale ativo.
 */
export function formatUsdCents(cents: number | null, locale: string): string {
  return formatCurrencyCents(cents, 'USD', locale);
}

/**
 * Formata centavos em BRL no padrão do locale ativo.
 */
export function formatBrlCents(cents: number | null, locale: string): string {
  return formatCurrencyCents(cents, 'BRL', locale);
}

/**
 * Converte centavos de USD para centavos de BRL usando a taxa em micros.
 * Arredonda para o centavo mais próximo.
 */
export function convertUsdCentsToBrlCents(
  usdCents: number,
  rateMicros: number,
): number {
  return Math.round((usdCents * rateMicros) / 1_000_000);
}

/**
 * Converte centavos de BRL para centavos de USD usando a taxa em micros.
 * Arredonda para o centavo mais próximo. Como o centavo de USD vale vários
 * centavos de BRL, o valor em R$ pode voltar alguns centavos diferente do
 * digitado — o preço canônico do app é sempre em USD.
 */
export function convertBrlCentsToUsdCents(
  brlCents: number,
  rateMicros: number,
): number {
  if (rateMicros <= 0) return 0;

  return Math.round((brlCents * 1_000_000) / rateMicros);
}

/**
 * Formata a taxa em micros com 4 casas, seguindo o locale: 5666600 ->
 * "5,6666" em pt-BR, "5.6666" em en-US.
 */
export function formatRateMicros(rateMicros: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
  }).format(rateMicros / 1_000_000);
}

/**
 * Formata a data de referência da cotação (YYYY-MM-DD) no formato curto do
 * locale: "30/11" em pt-BR, "11/30" em en-US.
 */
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

/**
 * Extrai o preço em USD de um acabamento específico da carta.
 */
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

/**
 * Extrai o preço em centavos de um acabamento específico da carta.
 */
export function getUsdPriceCentsForFinish(
  card: ScryfallCard,
  finish: CardFinish,
): number | null {
  return parseUsdToCents(getUsdPriceForFinish(card, finish));
}
