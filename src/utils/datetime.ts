export type RelativeUpdateKind = 'never' | 'now' | 'minutes' | 'hours' | 'days';

export interface RelativeUpdate {
  kind: RelativeUpdateKind;
  value: number;
}

export function getRelativeUpdate(
  timestamp: number | null,
  now = Date.now(),
): RelativeUpdate {
  if (timestamp == null) {
    return { kind: 'never', value: 0 };
  }

  const diffMs = Math.max(0, now - timestamp);
  const minutes = Math.floor(diffMs / 60_000);

  if (minutes < 1) {
    return { kind: 'now', value: 0 };
  }

  if (minutes < 60) {
    return { kind: 'minutes', value: minutes };
  }

  const hours = Math.floor(minutes / 60);

  if (hours < 24) {
    return { kind: 'hours', value: hours };
  }

  return { kind: 'days', value: Math.floor(hours / 24) };
}

export function formatShortDate(
  timestamp: number | null,
  locale: string,
): string | null {
  if (timestamp == null) {
    return null;
  }

  return new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(timestamp));
}
