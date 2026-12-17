import { CARD_NAMES } from '../data/cardNames';
import { createNameMatcher, type NameMatcher } from './cardTitle';

let matcher: NameMatcher | null = null;

export function getCardNameMatcher(): NameMatcher {
  if (!matcher) {
    matcher = createNameMatcher(CARD_NAMES);
  }

  return matcher;
}
