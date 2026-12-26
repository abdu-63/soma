import { Pressable, StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme';
import { AppText } from './AppText';

export interface SetDotsProps {
  sets: readonly boolean[];
  exerciseName: string;
  onToggle: (index: number) => void;
}

/** Ronds de séries tactiles 44 pt (`.set-dots`, `.set-dot`) avec état validé / suivant. */
export function SetDots({ sets, exerciseName, onToggle }: SetDotsProps) {
  const { theme, accessibility } = useTheme();
  const { colors, shadows, spacing, touchTargets } = theme;
  const firstUndone = sets.indexOf(false);

  return (
    <View
      accessible={false}
      accessibilityLabel={`Séries de ${exerciseName}`}
      style={[styles.row, { gap: spacing[8], marginTop: spacing[12] }]}>
      {sets.map((done, index) => {
        const isNext = index === firstUndone;
        return (
          <Pressable
            key={index}
            accessibilityRole="button"
            accessibilityLabel={`Série ${index + 1}${done ? ', validée' : ''}`}
            accessibilityHint="Touche pour corriger l’état de la série"
            accessibilityState={{ selected: done }}
            onPress={() => onToggle(index)}
            testID={`set-dot-${index}`}
            style={({ pressed }) => [
              styles.dot,
              {
                width: touchTargets.min,
                height: touchTargets.min,
                borderRadius: touchTargets.min / 2,
                backgroundColor: done ? colors.accentFill : colors.surface2,
                borderColor: done ? colors.accentFill : isNext ? colors.accent : colors.lineStrong,
                borderWidth: done ? 0 : isNext ? 2 : 1.5,
              },
              done ? shadows.sm : null,
              pressed && !accessibility.reduceMotion && styles.pressed,
              pressed && accessibility.reduceMotion && styles.pressedReduced,
            ]}>
            <AppText
              variant="subhead"
              color={done ? 'accentContrast' : isNext ? 'accentInk' : 'text2'}
              style={styles.label}
              accessible={false}>
              {index + 1}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  dot: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  pressed: {
    transform: [{ scale: 0.9 }],
  },
  pressedReduced: {
    opacity: 0.72,
  },
});
