import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { clamp } from '@/domain';

export interface ProgressRingProps {
  /** Progression entre 0 et 1. */
  progress: number;
  size?: number;
  strokeWidth?: number;
  color: string;
  trackColor: string;
  accessibilityLabel?: string;
  /**
   * Masque les enfants aux technologies d'assistance et expose l'anneau comme
   * une image unique. Passer `false` expose le centre (texte, région live).
   */
  hideChildren?: boolean;
  children?: ReactNode;
}

const DOT_COUNT = 30;

/**
 * Anneau de progression sans dépendance au dessin vectoriel : 30 pastilles
 * disposées en cercle, allumées proportionnellement à la progression.
 */
export function ProgressRing({
  progress,
  size = 78,
  strokeWidth = 6,
  color,
  trackColor,
  accessibilityLabel,
  hideChildren = true,
  children,
}: ProgressRingProps) {
  const dotSize = Math.max(2.5, strokeWidth * 0.55);
  const radius = (size - dotSize) / 2;
  const activeDots = Math.round(clamp(progress, 0, 1) * DOT_COUNT);

  return (
    <View
      accessible={hideChildren}
      accessibilityRole={hideChildren ? 'image' : undefined}
      accessibilityLabel={hideChildren ? accessibilityLabel : undefined}
      style={{ width: size, height: size }}>
      {Array.from({ length: DOT_COUNT }, (_, index) => {
        const angle = (-90 + (index * 360) / DOT_COUNT) * (Math.PI / 180);
        const left = size / 2 + radius * Math.cos(angle) - dotSize / 2;
        const top = size / 2 + radius * Math.sin(angle) - dotSize / 2;
        return (
          <View
            key={index}
            accessible={false}
            style={[
              styles.dot,
              {
                width: dotSize,
                height: dotSize,
                borderRadius: dotSize / 2,
                left,
                top,
                backgroundColor: index < activeDots ? color : trackColor,
              },
            ]}
          />
        );
      })}
      <View
        accessible={false}
        importantForAccessibility={hideChildren ? 'no-hide-descendants' : 'auto'}
        pointerEvents="none"
        style={styles.center}>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dot: {
    position: 'absolute',
  },
  center: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
