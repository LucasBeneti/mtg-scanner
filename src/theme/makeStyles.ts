import {
  StyleSheet,
  type ImageStyle,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { themes, type Theme } from './tokens';
import { useTheme } from './ThemeProvider';

type StyleInput = ViewStyle | TextStyle | ImageStyle;
type StyleMap = Record<string, any>;

/**
 * Builds both theme stylesheets once. Components call the returned hook to
 * pick the active theme without rebuilding styles on every render.
 */
export function makeStyles(
  factory: (theme: Theme) => Record<string, StyleInput>,
) {
  const light = StyleSheet.create(factory(themes.light)) as StyleMap;
  const dark = StyleSheet.create(factory(themes.dark)) as StyleMap;

  return function useStyles(): StyleMap {
    const { mode } = useTheme();
    return mode === 'dark' ? dark : light;
  };
}
