# Custom bottom sheet instead of a library

The result panel uses its own sheet built with `Animated` + `PanResponder`
(drag restricted to the handle and the peek), instead of `@gorhom/bottom-sheet` +
`react-native-reanimated` + `react-native-gesture-handler`. The choice avoids
native dependencies and a dev client rebuild, and keeps the gesture outside the
`ScrollView`. The cost is less polish and animation on the JS thread; migrating
to the library remains a follow-up if device behavior is not satisfactory.

## Alternatives considered

- `@gorhom/bottom-sheet`: better gestures and scroll integration, but requires
  three native dependencies and a dev client rebuild.
- Dragging from anywhere on the sheet: conflicts with content scrolling; would
  require gesture-handler/reanimated to work well.
