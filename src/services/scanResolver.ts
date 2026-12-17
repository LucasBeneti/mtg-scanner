import {
  getCachedCard,
  setCachedCard,
} from './cardCache';
import { getCardNameMatcher } from './cardNameCatalog';
import { pickRescueCandidate } from './candidateRanking';
import { cardNameMatchesTitle, CATALOG_MATCH_THRESHOLD } from './cardTitle';
import { normalizeCollectorNumber } from './collectorParser';
import {
  createScanResolver,
  type CardCache,
  type ScanRules,
} from './scanResolution';
import { setCodeIndex } from './setCodes';
import { scryfallGateway } from './scryfallGateway';

const defaultScanRules: ScanRules = {
  normalizeCollectorNumber,
  pickRescueCandidate: (hypotheses) =>
    pickRescueCandidate(
      hypotheses.map((hypothesis, index) => ({
        setCode: hypothesis.setCode,
        collectorNumber: hypothesis.collectorNumber,
        rawSetCode: hypothesis.rawSetCode ?? hypothesis.setCode,
        setRepaired: hypothesis.setRepaired ?? false,
        setKnown: hypothesis.setKnown ?? false,
        rule: null,
        rank: index + 1,
      })),
    ),
  titleMatches: (title, cardName) => cardNameMatchesTitle(title, cardName),
  canonicalNameForTitle: (title, setCode) => {
    const normalizedSet = setCode.trim().toLowerCase();

    if (!setCodeIndex.isKnown(normalizedSet)) {
      return null;
    }

    const match = getCardNameMatcher().find(title);

    if (!match || match.similarity < CATALOG_MATCH_THRESHOLD) {
      return null;
    }

    return match.name;
  },
};

const sqliteCardCache: CardCache = {
  get: (ref) => getCachedCard(ref.setCode, ref.collectorNumber),
  put: (ref, card) => setCachedCard(ref.setCode, ref.collectorNumber, card),
};

const scanResolver = createScanResolver({
  scryfall: scryfallGateway,
  cache: sqliteCardCache,
  rules: defaultScanRules,
});

export const resolveScan = scanResolver.resolve;
