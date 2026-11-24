import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { collectorBoxRect } from '../services/shotGeometry';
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
export function CameraOverlay({ frame }: CameraOverlayProps) {
  if (!frame) {
    return null;
  }

  const box = collectorBoxRect(frame);

  return (
    <View style={styles.overlayContainer} pointerEvents='none'>
      <View
        style={[styles.topHintWrapper, { top: Math.max(8, frame.y - 64) }]}
      >
        <View style={styles.topHintContainer}>
          <Text style={styles.topHintTitle}>Encaixe a carta na moldura</Text>
          <Text style={styles.topHintSubtitle}>
            Preencha a caixa amarela com o código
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
}

const styles = StyleSheet.create({
  overlayContainer: {
    ...StyleSheet.absoluteFill,
  },
  topHintWrapper: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
  },
  topHintContainer: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    alignItems: 'center',
  },
  topHintTitle: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '700',
  },
  topHintSubtitle: {
    color: '#94A3B8',
    fontSize: 13,
    marginTop: 2,
  },
  cardFrame: {
    position: 'absolute',
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.45)',
    borderRadius: 16,
  },
  corner: {
    position: 'absolute',
    width: 26,
    height: 26,
    borderColor: '#38BDF8',
    borderWidth: 4,
  },
  cornerTL: {
    top: -2,
    left: -2,
    borderRightWidth: 0,
    borderBottomWidth: 0,
    borderTopLeftRadius: 16,
  },
  cornerTR: {
    top: -2,
    right: -2,
    borderLeftWidth: 0,
    borderBottomWidth: 0,
    borderTopRightRadius: 16,
  },
  cornerBL: {
    bottom: -2,
    left: -2,
    borderRightWidth: 0,
    borderTopWidth: 0,
    borderBottomLeftRadius: 16,
  },
  cornerBR: {
    bottom: -2,
    right: -2,
    borderLeftWidth: 0,
    borderTopWidth: 0,
    borderBottomRightRadius: 16,
  },
  collectorBox: {
    position: 'absolute',
    borderWidth: 2,
    borderColor: '#FACC15',
    backgroundColor: 'rgba(250, 204, 21, 0.14)',
    borderRadius: 8,
  },
});
