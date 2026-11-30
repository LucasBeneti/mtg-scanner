import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { useAppT } from '../../i18n/useAppT';
import { useMoney } from '../../hooks/useMoney';
import { makeStyles } from '../../theme/makeStyles';
import { fonts, radius } from '../../theme/tokens';
import type { ListSummary } from '../../types/list';

interface ListPreviewCardProps {
  summary: ListSummary;
  index: number;
  onPress: () => void;
}

export function ListPreviewCard({
  summary,
  index,
  onPress,
}: ListPreviewCardProps) {
  const { format } = useMoney();
  const t = useAppT();
  const styles = useStyles();

  return (
    <Pressable
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
      onPress={onPress}
      accessibilityRole='button'
      accessibilityLabel={t('a11y.openList', { name: summary.name })}
    >
      <Text style={styles.index}>{String(index + 1).padStart(2, '0')}</Text>

      <View style={styles.info}>
        <Text style={styles.name} numberOfLines={1}>
          {summary.name}
        </Text>
        {summary.cardCount === 0 ? (
          <Text style={styles.meta}>{t('lists.noCards')}</Text>
        ) : (
          <Text style={styles.meta}>
            {t('lists.cardCount', { count: summary.cardCount })} ·{' '}
            <Text style={styles.metaValue}>
              {format(summary.estimatedValueUsdCents)}
            </Text>
          </Text>
        )}
      </View>

      <Text style={styles.chevron}>›</Text>
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors, shadows }) => ({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    paddingVertical: 15,
    ...shadows.card,
  },
  cardPressed: {
    opacity: 0.88,
  },
  index: {
    width: 24,
    flexShrink: 0,
    fontFamily: fonts.uiMedium,
    fontSize: 10.5,
    color: colors.muted,
  },
  info: {
    flex: 1,
  },
  name: {
    fontFamily: fonts.display,
    fontSize: 18,
    lineHeight: 23,
    color: colors.ink,
  },
  meta: {
    marginTop: 4,
    fontFamily: fonts.ui,
    fontSize: 11,
    color: colors.muted,
  },
  metaValue: {
    fontFamily: fonts.uiMedium,
    color: colors.brass,
    fontVariant: ['tabular-nums'],
  },
  chevron: {
    fontFamily: fonts.ui,
    fontSize: 18,
    color: colors.jade,
  },
}));
