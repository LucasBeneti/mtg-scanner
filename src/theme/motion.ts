/**
 * Shared motion tokens — single place to tune the feel of the app's
 * animations. Durations are in ms; spring configs are Reanimated inputs.
 */
export const durations = {
  fast: 150,
  base: 220,
  slow: 320,
} as const;

/** Press-in/out feedback (PressableScale). */
export const pressSpring = {
  damping: 20,
  stiffness: 400,
  mass: 0.6,
} as const;

/** Thumb slide for segmented toggles. */
export const thumbSpring = {
  damping: 24,
  stiffness: 320,
  mass: 0.8,
} as const;

/** Enter spring for modal content. */
export const enterSpring = {
  damping: 26,
  stiffness: 300,
  mass: 0.9,
} as const;
