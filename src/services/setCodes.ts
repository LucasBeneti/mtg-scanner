import { SET_CODES } from '../data/setCodes';
import { createSetCodeIndex } from './setCodeRepair';

/**
 * Índice único de siglas de edição conhecidas (Scryfall), usado para validar
 * a leitura do rodapé antes de consultar a rede. A lista é regenerada por
 * `scripts/generate-set-codes.mjs` a cada release.
 */
export const setCodeIndex = createSetCodeIndex(SET_CODES);
