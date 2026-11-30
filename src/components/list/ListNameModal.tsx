import React, { useState } from 'react';
import { useAppT } from '../../i18n/useAppT';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { describeError } from '../../i18n/describeError';
import { makeStyles } from '../../theme/makeStyles';
import { useTheme } from '../../theme/ThemeProvider';
import { fonts, radius } from '../../theme/tokens';
import { MAX_LIST_NAME_LENGTH, normalizeListName } from '../../utils/listName';

interface ListNameModalProps {
  title: string;
  confirmLabel: string;
  initialValue?: string;
  onClose: () => void;
  onSubmit: (name: string) => Promise<void>;
}

export function ListNameModal({
  title,
  confirmLabel,
  initialValue,
  onClose,
  onSubmit,
}: ListNameModalProps) {
  const insets = useSafeAreaInsets();
  const t = useAppT();
  const [name, setName] = useState(initialValue ?? '');
  const { colors } = useTheme();
  const styles = useStyles();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async () => {
    if (isSubmitting) return;

    try {
      const normalizedName = normalizeListName(name);
      setErrorMessage(null);
      setIsSubmitting(true);
      await onSubmit(normalizedName);
    } catch (error) {
      setErrorMessage(describeError(error, t, 'errors.saveList'));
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
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.description}>
              {t('lists.nameDescription')}
            </Text>

            <TextInput
              style={styles.input}
              value={name}
              onChangeText={(text) => {
                setName(text);
                if (errorMessage) setErrorMessage(null);
              }}
              placeholder={t('lists.namePlaceholder')}
              placeholderTextColor={colors.muted}
              selectionColor={colors.jade}
              maxLength={MAX_LIST_NAME_LENGTH}
              autoFocus
              autoCapitalize='sentences'
              returnKeyType='done'
              editable={!isSubmitting}
              onSubmitEditing={() => void handleSubmit()}
              accessibilityLabel={t('a11y.listName')}
            />

            <View style={styles.inputMetaRow}>
              <Text style={styles.inputHint}>
                {name.length}/{MAX_LIST_NAME_LENGTH}
              </Text>
            </View>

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
                  <Text style={styles.confirmButtonText}>{confirmLabel}</Text>
                )}
              </Pressable>
            </View>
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
  description: {
    marginTop: 6,
    fontFamily: fonts.ui,
    fontSize: 12,
    lineHeight: 18,
    color: colors.muted,
  },
  input: {
    marginTop: 16,
    borderRadius: radius.md,
    backgroundColor: colors.ash,
    color: colors.ink,
    fontFamily: fonts.uiMedium,
    fontSize: 15,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  inputMetaRow: {
    alignItems: 'flex-end',
    marginTop: 6,
  },
  inputHint: {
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
}));
