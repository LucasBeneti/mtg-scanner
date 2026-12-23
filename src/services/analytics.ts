import PostHog from 'posthog-react-native';

const apiKey = process.env.EXPO_PUBLIC_POSTHOG_API_KEY;
const host = process.env.EXPO_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com';
const isDevTrackingEnabled = process.env.EXPO_PUBLIC_POSTHOG_DEV === '1';

export const isAnalyticsEnabled =
  Boolean(apiKey) && (!__DEV__ || isDevTrackingEnabled);

export const posthog = new PostHog(apiKey ?? 'phc_analytics_disabled', {
  host,
  disabled: !isAnalyticsEnabled,
  captureAppLifecycleEvents: true,
  sessionReplayConfig: {
    maskAllTextInputs: true,
    maskAllImages: true,
    screenshotScale: 0.5,
    screenshotColorMode: 'RGB_565',
    screenshotCompressionQuality: 30,
    throttleDelayMs: 1000,
  },
});

if (isAnalyticsEnabled) {
  posthog.register({
    environment: __DEV__ ? 'development' : 'production',
  });
}

type LookupSource = 'auto' | 'manual';

export type AnalyticsEventProps = Record<
  string,
  string | number | boolean | null
>;

export interface AnalyticsEvents {
  'scan session started': {
    mode: 'quick' | 'list';
    list_id: number | null;
  };
  'scan code detected': {
    set_code: string;
    collector_number: string;
    rungs_used: number;
    parsed_by: 'strict' | 'same_line' | 'pair';
    set_repaired: boolean;
    torch_on: boolean;
  };
  'scan shot': {
    result: 'parsed' | 'rejected' | 'error';
    reject_reason:
      | 'no_anchor'
      | 'no_number'
      | 'unsupported_number'
      | 'disagreement'
      | 'unconfirmed'
      | 'unknown_set'
      | null;
    focus_locked: boolean;
    capture_ms: number;
    ocr_ms: number;
    total_ms: number;
    rungs: number;
    parsed_by: 'strict' | 'same_line' | 'pair' | null;
    blur_score: number | null;
    recaptured: boolean;
  };
  'scan lookup succeeded': {
    source: LookupSource;
    from_cache: boolean;
    latency_ms: number;
    set_code: string;
    collector_number: string;
    has_usd_price: boolean;
    finish_count: number;
    candidate_rank: number | null;
    candidates_tried: number;
    set_repaired: boolean;
    rescued: boolean;
    title_fallback: boolean;
  };
  'scan lookup failed': {
    source: LookupSource;
    rescued: boolean;
    title_fallback: boolean;
    error_kind: 'not_found' | 'rate_limited' | 'network' | 'http_error';
    http_status: number | null;
    latency_ms: number;
    set_code: string;
    collector_number: string;
    candidate_rank: number | null;
  };
  'scan session ended': {
    mode: 'quick' | 'list';
    list_id: number | null;
    duration_ms: number;
    scan_attempts: number;
    empty_scans: number;
    ocr_errors: number;
    codes_detected: number;
    lookups_succeeded: number;
    lookups_failed: number;
    manual_entries: number;
    cards_added: number;
    cards_skipped: number;
    torch_used: boolean;
  };
  'manual entry opened': {
    source: 'banner' | 'button';
    reason: 'ocr_hint' | 'lookup_error';
  };
  'manual entry submitted': {
    valid: boolean;
  };
  'manual entry rejected': {
    error_kind: 'invalid_format';
  };
  'card sheet expanded': {
    source: LookupSource | 'peek';
    from_cache: boolean;
  };
  'card finish selected': {
    finish: 'normal' | 'foil' | 'etched';
    has_price: boolean;
  };
  'card added to list': {
    list_id: number;
    set_code: string;
    collector_number: string;
    finish: 'normal' | 'foil' | 'etched';
    quantity: number;
    was_already_in_list: boolean;
    has_entry_price: boolean;
  };
  'card add failed': {
    list_id: number;
    error_kind: 'list_not_found' | 'unknown';
  };
  'card skipped': {
    list_id: number;
    set_code: string;
  };
  'list created': Record<string, never>;
  'list renamed': {
    list_id: number;
  };
  'list deleted': {
    list_id: number;
    card_count: number;
    age_days: number;
  };
  'list opened': {
    list_id: number;
    source: 'home' | 'all_lists';
    card_count: number;
    estimated_value_usd_cents: number;
  };
  'scanner opened': {
    source: 'home_primary' | 'home_secondary' | 'list_detail';
    list_id: number | null;
  };
  'about opened': {
    source: 'home_footer';
  };
  'preferences opened': {
    source: 'home_header';
  };
  'theme changed': {
    mode: 'light' | 'dark';
  };
  'haptics changed': {
    enabled: boolean;
  };
  'locale changed': {
    locale: 'en-US' | 'pt-BR' | 'system';
  };
  'prices refreshed': {
    list_id: number;
    item_count: number;
    updated_count: number;
    no_price_count: number;
    not_found_count: number;
    failed_count: number;
    duration_ms: number;
  };
  'prices refresh failed': {
    list_id: number;
    item_count: number;
    error_kind: 'unknown';
  };
  'list item quantity changed': {
    direction: 'increment' | 'decrement';
    finish: 'normal' | 'foil' | 'etched';
    quantity_before: number;
  };
  'list item removed': {
    finish: 'normal' | 'foil' | 'etched';
    quantity: number;
  };
  'list item detail opened': {
    list_id: number;
    finish: 'normal' | 'foil' | 'etched';
    quantity: number;
    price_source: 'manual' | 'current' | 'entry' | 'none';
  };
  'list item price overridden': {
    list_id: number;
    finish: 'normal' | 'foil' | 'etched';
    had_override: boolean;
    has_note: boolean;
    price_delta_cents: number | null;
  };
  'list item price override cleared': {
    list_id: number;
    finish: 'normal' | 'foil' | 'etched';
  };
}

export function track<K extends keyof AnalyticsEvents>(
  event: K,
  props?: AnalyticsEvents[K],
): void {
  try {
    posthog.capture(event, props ? (props as AnalyticsEventProps) : undefined);
  } catch {}
}

export function screen(name: string, props?: AnalyticsEventProps): void {
  try {
    void posthog.screen(name, props).catch(() => undefined);
  } catch {}
}

const REPLAY_SAMPLE_RATE = 0.2;
const isReplaySampledIn = Math.random() < REPLAY_SAMPLE_RATE;

export function startSessionReplayIfSampled(): void {
  if (!isAnalyticsEnabled || !isReplaySampledIn) {
    return;
  }

  try {
    void posthog.startSessionRecording().catch(() => undefined);
  } catch {}
}

export function stopSessionReplay(): void {
  if (!isAnalyticsEnabled) {
    return;
  }

  try {
    void posthog.stopSessionRecording().catch(() => undefined);
  } catch {}
}
