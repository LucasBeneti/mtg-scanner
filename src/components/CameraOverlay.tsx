import React from 'react';
import { useAppT } from '../i18n/useAppT';
import { StyleSheet, Text, View } from 'react-native';
import { collectorBoxRect } from '../services/shotGeometry';
import { fonts, scannerColors as colors } from '../theme/tokens';
import type { Rect } from '../types/geometry';

interface CameraOverlayProps {
  /** Moldura calculada com `cardFrameRect` (coordenadas da view). */
  frame: Rect | null;
}

/**
 * Overlay do scanner: desenha a moldura da carta e a sub-caixa do rodapé. A
 * moldura vem pronta do scanner para o guia e o ponto de foco usarem o mesmo
 * retângulo.
 */
export const CameraOverlay = React.memo(function CameraOverlay({
  frame,
}: CameraOverlayProps) {
  const t = useAppT();

  if (!frame) {
    return null;
  }

  const box = collectorBoxRect(frame);

  return (
    <View style={styles.overlayContainer} pointerEvents='none'>
      <View
        style={[styles.topHintWrapper, { top: Math.max(8, frame.y - 72) }]}
      >
        <View style={styles.topHintContainer}>
          <Text style={styles.topHintTitle}>{t('scanner.frameTitle')}</Text>
          <Text style={styles.topHintSubtitle}>
            {t('scanner.frameSubtitle')}
          </Text>
        </View>
      </View>

      <View
        style={[
          styles.cardFrame,
          {
            left: frame.x,
            top: frame.y,
            width: frame.width,
            height: frame.height,
          },
        ]}
      >
        <View style={[styles.corner, styles.cornerTL]} />
        <View style={[styles.corner, styles.cornerTR]} />
        <View style={[styles.corner, styles.cornerBL]} />
        <View style={[styles.corner, styles.cornerBR]} />

        <View
          style={[
            styles.collectorBox,
            {
              left: box.x - frame.x,
              top: box.y - frame.y,
              width: box.width,
              height: box.height,
            },
          ]}
        />
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  overlayContainer: {
    ...StyleSheet.absoluteFill,
  },
  topHintWrapper: {
    position: 'absolute',
    left: 24,
    right: 24,
    alignItems: 'center',
  },
  topHintContainer: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 16,
    backgroundColor: colors.scannerPanel,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.scannerHairline,
  },
  topHintTitle: {
    fontFamily: fonts.uiMedium,
    fontSize: 14,
    color: colors.white,
  },
  topHintSubtitle: {
    marginTop: 3,
    fontFamily: fonts.ui,
    fontSize: 12,
    color: colors.scannerMuted,
  },
  cardFrame: {
    position: 'absolute',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    borderRadius: 18,
  },
  corner: {
    position: 'absolute',
    width: 28,
    height: 28,
    borderColor: 'rgba(255, 255, 255, 0.9)',
    borderWidth: 3,
  },
  cornerTL: {
    top: -1,
    left: -1,
    borderRightWidth: 0,
    borderBottomWidth: 0,
    borderTopLeftRadius: 18,
  },
  cornerTR: {
    top: -1,
    right: -1,
    borderLeftWidth: 0,
    borderBottomWidth: 0,
    borderTopRightRadius: 18,
  },
  cornerBL: {
    bottom: -1,
    left: -1,
    borderRightWidth: 0,
    borderTopWidth: 0,
    borderBottomLeftRadius: 18,
  },
  cornerBR: {
    bottom: -1,
    right: -1,
    borderLeftWidth: 0,
    borderTopWidth: 0,
    borderBottomRightRadius: 18,
  },
  collectorBox: {
    position: 'absolute',
    borderWidth: 2,
    borderColor: colors.ember,
    backgroundColor: 'rgba(184, 69, 34, 0.2)',
    borderRadius: 8,
  },
});
