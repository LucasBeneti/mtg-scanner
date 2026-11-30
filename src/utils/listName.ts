export const MAX_LIST_NAME_LENGTH = 40;

export type ListNameErrorCode = 'EMPTY' | 'TOO_LONG';

export class InvalidListNameError extends Error {
  readonly code: ListNameErrorCode;
  readonly params: Record<string, unknown>;

  constructor(code: ListNameErrorCode, params: Record<string, unknown> = {}) {
    super(
      code === 'EMPTY'
        ? 'List name cannot be empty.'
        : `List name must have at most ${params.max} characters.`,
    );
    this.name = 'InvalidListNameError';
    this.code = code;
    this.params = params;
  }
}

export function normalizeListName(rawName: string): string {
  const name = rawName.trim();

  if (!name) {
    throw new InvalidListNameError('EMPTY');
  }

  if (name.length > MAX_LIST_NAME_LENGTH) {
    throw new InvalidListNameError('TOO_LONG', { max: MAX_LIST_NAME_LENGTH });
  }

  return name;
}
