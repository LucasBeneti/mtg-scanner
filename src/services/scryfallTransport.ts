export const SCRYFALL_BASE_URL = 'https://api.scryfall.com';

export const SCRYFALL_USER_AGENT = 'MTGScannerMobile/0.1 (Expo React Native)';

export const SCRYFALL_HEADERS = {
  'User-Agent': SCRYFALL_USER_AGENT,
  Accept: 'application/json',
};

const MIN_REQUEST_INTERVAL_MS = 550;
let lastRequestTimestamp = 0;

export async function waitForRateLimit(): Promise<void> {
  const now = Date.now();
  const elapsed = now - lastRequestTimestamp;

  if (elapsed < MIN_REQUEST_INTERVAL_MS) {
    await new Promise((resolve) =>
      setTimeout(resolve, MIN_REQUEST_INTERVAL_MS - elapsed),
    );
  }

  lastRequestTimestamp = Date.now();
}
