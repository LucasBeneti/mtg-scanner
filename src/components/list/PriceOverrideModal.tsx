import React, { useMemo, useState } from 'react';
import { useAppT } from '../../i18n/useAppT';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { describeError } from '../../i18n/describeError';
import { useLocale } from '../../i18n/LocaleProvider';
import { useFxRate } from '../../hooks/useFxRate';
import { makeStyles } from '../../theme/makeStyles';
import { useTheme } from '../../theme/ThemeProvider';
import { fonts, radius } from '../../theme/tokens';
import { useMoney } from '../../hooks/useMoney';
import type { CardListItem } from '../../types/list';
import type { Currency } from '../../types/currency';
import { formatShortDate } from '../../utils/datetime';
import { convertUsdCentsToBrlCents } from '../../utils/money';
import {
  formatCentsForInput,
  MAX_PRICE_OVERRIDE_NOTE_LENGTH,
  normalizePriceOverrideNote,
  parsePriceInputToUsdCents,
} from '../../utils/priceOverride';

interface PriceOverrideModalProps {
  item: CardListItem;
  onClose: () => void;
  onSubmit: (priceUsdCents: number, note: string | null) => Promise<void>;
  onRequestRemove: () => void;
}

export function PriceOverrideModal({
  item,
  onClose,
  onSubmit,
  onRequestRemove,
}: PriceOverrideModalProps) {
  const insets = useSafeAreaInsets();
  const t = useAppT();
  const { locale } = useLocale();
  const fx = useFxRate();
  const { format, formatLineTotal } = useMoney();
  const { colors } = useTheme();
  const styles = useStyles();

  const inputCurrency: Currency =
    fx.currency === 'BRL' && fx.rate ? 'BRL' : 'USD';
  const hasOverride = item.priceOverrideUsdCents != null;
  const basePriceUsdCents =
    item.priceOverrideUsdCents ??
    item.currentPriceUsdCents ??
    item.entryPriceUsdCents;

  const [priceText, setPriceText] = useState(() => {
    if (basePriceUsdCents == null) return '';

    if (inputCurrency === 'BRL' && fx.rate) {
      return formatCentsForInput(
        convertUsdCentsToBrlCents(basePriceUsdCents, fx.rate.rateMicros),
      );
    }

    return formatCentsForInput(basePriceUsdCents);
  });
  const [note, setNote] = useState(item.priceOverrideNote ?? '');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const previewUsdCents = useMemo(() => {
    if (!priceText.trim()) return null;

    try {
      return parsePriceInputToUsdCents(priceText, {
        currency: inputCurrency,
        rateMicros: fx.rate?.rateMicros ?? null,
      });
    } catch {
      return null;
    }
  }, [priceText, inputCurrency, fx.rate]);

  const displayName = item.snapshot.printedName ?? item.snapshot.name;
  const editedAt = formatShortDate(item.priceOverrideUpdatedAt, locale);

  const handleSubmit = async () => {
    if (isSubmitting) return;

    try {
      const priceUsdCents = parsePriceInputToUsdCents(priceText, {
        currency: inputCurrency,
        rateMicros: fx.rate?.rateMicros ?? null,
      });
      const normalizedNote = normalizePriceOverrideNote(note);

      setErrorMessage(null);
      setIsSubmitting(true);

      await onSubmit(priceUsdCents, normalizedNote);
    } catch (error) {
      setErrorMessage(describeError(error, t, 'errors.savePrice'));
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      visible
      transparent
      animationType='fade'
      onRequestClose={() => {
        if (!isSubmitting) onClose();
      }}
    >
      <KeyboardAvoidingView
        style={styles.keyboardView}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View
          style={[
            styles.backdrop,
            {
              paddingTop: insets.top + 16,
              paddingBottom: insets.bottom + 16,
            },
          ]}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={onClose}
            disabled={isSubmitting}
            accessible={false}
          />

          <View style={styles.card}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps='handled'
            >
              <Text style={styles.title}>{t('priceOverride.title')}</Text>
              <Text style={styles.cardName} numberOfLines={2}>
                {displayName}
              </Text>
              <Text style={styles.cardMeta}>
                {item.setCode.toUpperCase()} #{item.collectorNumber} ·{' '}
                {t(`finish.${item.finish}`)}
              </Text>

              <View style={styles.referenceBox}>
                <View style={styles.referenceRow}>
                  <Text style={styles.referenceLabel}>
                    {t('priceOverride.market')}
                  </Text>
                  <Text style={styles.referenceValue}>
                    {item.currentPriceUsdCents == null
                      ? t('common.noPrice')
                      : `${format(item.currentPriceUsdCents)} ${t('common.perUnit')}`}
                  </Text>
                </View>

                <View style={styles.referenceRow}>
                  <Text style={styles.referenceLabel}>
                    {t('priceOverride.entry')}
                  </Text>
                  <Text style={styles.referenceValue}>
                    {item.entryPriceUsdCents == null
                      ? '—'
                      : `${format(item.entryPriceUsdCents)} ${t('common.perUnit')}`}
                  </Text>
                </View>

                {hasOverride && editedAt ? (
                  <View style={styles.referenceRow}>
                    <Text style={styles.referenceLabel}>
                      {t('priceOverride.lastEdit')}
                    </Text>
                    <Text style={styles.referenceValue}>{editedAt}</Text>
                  </View>
                ) : null}
              </View>

              <Text style={styles.fieldLabel}>
                {t('priceOverride.unitPrice', {
                  symbol: inputCurrency === 'BRL' ? 'R$' : 'US$',
                })}
              </Text>

              <View style={styles.priceInputRow}>
                <Text style={styles.pricePrefix}>
                  {inputCurrency === 'BRL' ? 'R$' : 'US$'}
                </Text>
                <TextInput
                  style={styles.priceInput}
                  value={priceText}
                  onChangeText={(text) => {
                    setPriceText(text);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder={t('priceOverride.pricePlaceholder')}
                  placeholderTextColor={colors.muted}
                  selectionColor={colors.jade}
                  keyboardType='decimal-pad'
                  inputMode='decimal'
                  autoFocus
                  editable={!isSubmitting}
                  onSubmitEditing={() => void handleSubmit()}
                  accessibilityLabel={t('a11y.unitPrice')}
                />
              </View>

              <Text style={styles.helperText}>
                {t('priceOverride.appliesToAll', {
                  count: item.quantity,
                  copies: t('lists.copies', { count: item.quantity }),
                })}
                {inputCurrency === 'BRL' ? t('priceOverride.brlNote') : ''}
              </Text>

              {previewUsdCents != null ? (
                <Text style={styles.previewText}>
                  {item.quantity} × {format(previewUsdCents)} ={' '}
                  {formatLineTotal(previewUsdCents, item.quantity)}
                </Text>
              ) : null}

              <Text style={styles.fieldLabel}>
                {t('priceOverride.noteLabel')}
              </Text>
              <TextInput
                style={styles.noteInput}
                value={note}
                onChangeText={(text) => {
                  setNote(text);
                  if (errorMessage) setErrorMessage(null);
                }}
                placeholder={t('priceOverride.notePlaceholder')}
                placeholderTextColor={colors.muted}
                selectionColor={colors.jade}
                maxLength={MAX_PRICE_OVERRIDE_NOTE_LENGTH}
                multiline
                numberOfLines={3}
                editable={!isSubmitting}
                accessibilityLabel={t('a11y.priceNote')}
              />
              <Text style={styles.noteCounter}>
                {note.length}/{MAX_PRICE_OVERRIDE_NOTE_LENGTH}
              </Text>

              {errorMessage ? (
                <Text style={styles.errorText}>{errorMessage}</Text>
              ) : null}

              <View style={styles.actionsRow}>
                <Pressable
                  style={[styles.button, styles.cancelButton]}
                  onPress={onClose}
                  disabled={isSubmitting}
                  accessibilityRole='button'
                >
                  <Text style={styles.cancelButtonText}>
                    {t('common.cancel')}
                  </Text>
                </Pressable>

                <Pressable
                  style={[styles.button, styles.confirmButton]}
                  onPress={() => void handleSubmit()}
                  disabled={isSubmitting}
                  accessibilityRole='button'
                  accessibilityState={{ disabled: isSubmitting }}
                >
                  {isSubmitting ? (
                    <ActivityIndicator size='small' color={colors.onJade} />
                  ) : (
                    <Text style={styles.confirmButtonText}>
                      {t('common.save')}
                    </Text>
                  )}
                </Pressable>
              </View>

              {hasOverride ? (
                <Pressable
                  style={styles.removeButton}
                  onPress={onRequestRemove}
                  disabled={isSubmitting}
                  accessibilityRole='button'
                  accessibilityLabel={t('a11y.removeManualPrice')}
                  hitSlop={6}
                >
                  <Text style={styles.removeButtonText}>
                    {t('priceOverride.removeButton')}
                  </Text>
                </Pressable>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const useStyles = makeStyles(({ colors, shadows }) => ({
  keyboardView: {
    flex: 1,
  },
  backdrop: {
    flex: 1,
    backgroundColor: colors.scrim,
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '100%',
    alignSelf: 'center',
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    padding: 22,
    ...shadows.sheet,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 22,
    lineHeight: 28,
    color: colors.ink,
  },
  cardName: {
    marginTop: 6,
    fontFamily: fonts.displayMedium,
    fontSize: 16,
    lineHeight: 21,
    color: colors.ink,
  },
  cardMeta: {
    marginTop: 4,
    fontFamily: fonts.ui,
    fontSize: 11,
    letterSpacing: 0.4,
    color: colors.muted,
  },
  referenceBox: {
    marginTop: 14,
    borderRadius: radius.md,
    backgroundColor: colors.ash,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 8,
  },
  referenceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  referenceLabel: {
    fontFamily: fonts.ui,
    fontSize: 10,
    color: colors.muted,
  },
  referenceValue: {
    fontFamily: fonts.uiMedium,
    fontSize: 11,
    color: colors.ink,
  },
  fieldLabel: {
    marginTop: 16,
    marginBottom: 6,
    fontFamily: fonts.uiBold,
    fontSize: 10,
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  priceInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.md,
    backgroundColor: colors.ash,
    paddingHorizontal: 14,
  },
  pricePrefix: {
    marginRight: 8,
    fontFamily: fonts.uiMedium,
    fontSize: 13,
    color: colors.muted,
  },
  priceInput: {
    flex: 1,
    paddingVertical: 12,
    fontFamily: fonts.uiBold,
    fontSize: 18,
    color: colors.ink,
  },
  helperText: {
    marginTop: 6,
    fontFamily: fonts.ui,
    fontSize: 10.5,
    lineHeight: 16,
    color: colors.muted,
  },
  previewText: {
    marginTop: 6,
    fontFamily: fonts.displayMedium,
    fontSize: 14.5,
    color: colors.brass,
    fontVariant: ['tabular-nums'],
  },
  noteInput: {
    borderRadius: radius.md,
    backgroundColor: colors.ash,
    color: colors.ink,
    fontFamily: fonts.ui,
    fontSize: 13,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 80,
    textAlignVertical: 'top',
  },
  noteCounter: {
    alignSelf: 'flex-end',
    marginTop: 6,
    fontFamily: fonts.ui,
    fontSize: 10,
    color: colors.muted,
  },
  errorText: {
    marginTop: 8,
    fontFamily: fonts.ui,
    fontSize: 12,
    lineHeight: 17,
    color: colors.ember,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 20,
  },
  button: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButton: {
    backgroundColor: colors.ash,
  },
  cancelButtonText: {
    fontFamily: fonts.uiMedium,
    fontSize: 13,
    color: colors.ink,
  },
  confirmButton: {
    backgroundColor: colors.jade,
    ...shadows.button,
  },
  confirmButtonText: {
    fontFamily: fonts.uiBold,
    fontSize: 13,
    color: colors.onJade,
  },
  removeButton: {
    alignSelf: 'center',
    marginTop: 14,
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  removeButtonText: {
    fontFamily: fonts.uiBold,
    fontSize: 11,
    color: colors.ember,
  },
}));
