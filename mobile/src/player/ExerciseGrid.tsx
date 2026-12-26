import { Ionicons } from '@expo/vector-icons';
import { Image, Pressable, StyleSheet, View } from 'react-native';

import { getExerciseImage } from '@/domain';
import type { ActiveWorkout, Exercise } from '@/domain';
import { useTheme } from '@/theme';
import { AppText } from '@/ui';

export interface ExerciseGridProps {
  active: ActiveWorkout;
  onJump: (index: number) => void;
}

interface ExerciseStatus {
  finished: boolean;
  skipped: boolean;
  current: boolean;
  label: string;
}

function describeExercise(
  active: ActiveWorkout,
  exercise: Exercise,
  index: number
): ExerciseStatus {
  const doneArr = active.done[index] ?? [];
  const doneCount = doneArr.filter(Boolean).length;
  const finished = doneArr.length > 0 && doneArr.every(Boolean);
  const skipped = Boolean(active.skipped[index]) && !finished;
  const current = active.currentIndex === index && !finished && !skipped;
  const label = finished
    ? 'terminé'
    : skipped
      ? 'passé'
      : current
        ? 'en cours'
        : `${doneCount} série${doneCount === 1 ? '' : 's'} sur ${exercise.sets}`;
  return { finished, skipped, current, label };
}

/** Grille des exercices de la séance : état de chacun et accès direct pour corriger. */
export function ExerciseGrid({ active, onJump }: ExerciseGridProps) {
  const { theme, accessibility } = useTheme();
  const { colors, radii, spacing } = theme;
  const exercises = active.exercises;

  return (
    <View style={{ marginTop: spacing[16] }} testID="exercise-grid">
      <AppText variant="eyebrow" color="text3" style={styles.sectionLabel}>
        Exercices de la séance
      </AppText>
      <View style={[styles.grid, { marginTop: spacing[10], gap: spacing[8] }]}>
        {exercises.map((exercise, index) => {
          const status = describeExercise(active, exercise, index);
          const imageSource = getExerciseImage(exercise.id);
          return (
            <Pressable
              key={`${exercise.id}-${index}`}
              accessibilityRole="button"
              accessibilityLabel={`Exercice ${index + 1} : ${exercise.name}, ${status.label}`}
              accessibilityState={{ selected: status.current }}
              onPress={() => onJump(index)}
              testID={`exercise-grid-${index}`}
              style={({ pressed }) => [
                styles.cell,
                {
                  borderRadius: radii['3xl'],
                  padding: spacing[8],
                  gap: spacing[8],
                  backgroundColor: status.current ? colors.surface2 : colors.surface,
                  borderColor: status.current
                    ? colors.accent
                    : theme.highContrast
                      ? colors.lineStrong
                      : colors.line,
                },
                pressed && !accessibility.reduceMotion && styles.pressed,
                pressed && accessibility.reduceMotion && styles.pressedReduced,
              ]}>
              <View
                style={[
                  styles.thumb,
                  {
                    borderRadius: radii.md,
                    backgroundColor: colors.media,
                    borderColor: theme.highContrast ? colors.lineStrong : colors.line,
                  },
                ]}>
                {imageSource !== undefined ? (
                  <Image
                    source={imageSource}
                    style={styles.thumbImage}
                    resizeMode="contain"
                    accessible={false}
                    accessibilityIgnoresInvertColors
                  />
                ) : (
                  <Ionicons
                    name="barbell-outline"
                    size={30}
                    color={colors.text3}
                    accessible={false}
                  />
                )}
                <View
                  style={[
                    styles.badge,
                    {
                      borderRadius: radii.pill,
                      backgroundColor: status.finished
                        ? colors.successSoft
                        : status.current
                          ? colors.accentFill
                          : colors.surface2,
                    },
                  ]}>
                  {status.finished ? (
                    <Ionicons
                      name="checkmark"
                      size={14}
                      color={colors.success}
                      accessible={false}
                    />
                  ) : (
                    <AppText
                      variant="chip"
                      color={status.current ? 'accentContrast' : 'text2'}
                      style={styles.badgeText}
                      accessible={false}>
                      {index + 1}
                    </AppText>
                  )}
                </View>
              </View>
              <AppText
                variant="footnote"
                color={
                  status.current
                    ? 'accentInk'
                    : status.finished
                      ? 'success'
                      : status.skipped
                        ? 'text3'
                        : 'text2'
                }
                numberOfLines={2}
                style={[styles.name, status.skipped ? styles.skippedName : null]}>
                {exercise.name}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionLabel: {
    fontSize: 10,
    letterSpacing: 0.9,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  cell: {
    width: '48%',
    minHeight: 44,
    borderWidth: 1,
  },
  thumb: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  badge: {
    position: 'absolute',
    top: 6,
    left: 6,
    minWidth: 24,
    height: 24,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontSize: 10,
  },
  name: {
    flex: 1,
    fontWeight: '600',
    lineHeight: 15,
  },
  skippedName: {
    textDecorationLine: 'line-through',
  },
  pressed: {
    transform: [{ scale: 0.985 }],
  },
  pressedReduced: {
    opacity: 0.72,
  },
});
