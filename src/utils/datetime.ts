/**
 * Estado relativo de uma atualização, pronto para tradução — a função é
 * deliberadamente agnóstica de idioma; a tela escolhe a chave/plural.
 */
export type RelativeUpdateKind = 'never' | 'now' | 'minutes' | 'hours' | 'days';

export interface RelativeUpdate {
  kind: RelativeUpdateKind;
  /** Quantidade da unidade (ignorado para 'never' e 'now'). */
  value: number;
}

/** Reduz um timestamp para "agora", "há N min/h/d" ou "nunca". */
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

/**
 * Formata um timestamp como data curta no padrão do locale ativo:
 * "15/11/2026" em pt-BR, "11/15/2026" em en-US.
 */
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
