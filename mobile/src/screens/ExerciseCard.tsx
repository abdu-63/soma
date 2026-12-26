import { Ionicons } from '@expo/vector-icons';
import { Image, Pressable, StyleSheet, View } from 'react-native';

import { getExerciseImage, pad2 } from '@/domain';
import type { ActiveWorkout, Exercise } from '@/domain';
import { useTheme } from '@/theme';
import { AppText } from '@/ui';

export interface ExerciseCardProps {
  exercise: Exercise;
  index: number;
  /** Séance en cours si elle correspond à l'onglet affiché. */
  active: ActiveWorkout | null;
  onOpen: () => void;
}

function getActiveState(active: ActiveWorkout, exercise: Exercise, index: number) {
  const doneArray = active.done[index] ?? Array<boolean>(exercise.sets).fill(false);
  const doneCount = doneArray.filter(Boolean).length;
  const finished = doneArray.length > 0 && doneArray.every(Boolean);
  const skipped = Boolean(active.skipped[index]) && !finished;
  const current = active.currentIndex === index && !finished && !skipped;
  const flag = finished ? 'Terminé' : skipped ? 'Passé' : current ? 'En cours' : '';
  const label = skipped
    ? 'Exercice passé'
    : `${doneCount}/${exercise.sets} série${doneCount === 1 ? '' : 's'}`;
  return { doneArray, doneCount, finished, skipped, current, flag, label };
}

function ActiveState({
  active,
  exercise,
  index,
}: {
  active: ActiveWorkout;
  exercise: Exercise;
  index: number;
}) {
  const { theme } = useTheme();
  const { colors } = theme;
  const { doneArray, finished, flag, label } = getActiveState(active, exercise, index);

  return (
    <View
      style={[
        styles.stateRow,
        {
          marginTop: 8,
          paddingTop: 8,
          borderTopWidth: 1,
          borderTopColor: colors.line,
        },
      ]}>
      <View style={styles.dots} accessible={false}>
        {doneArray.map((done, dotIndex) => (
          <View
            key={dotIndex}
            style={[
              styles.dot,
              {
                backgroundColor: done
                  ? finished
                    ? colors.success
                    : colors.accent
                  : colors.lineStrong,
              },
            ]}
          />
        ))}
      </View>
      <AppText
        variant="footnote"
        color={finished ? 'success' : 'text2'}
        style={{ fontWeight: '600' }}>
        {label}
      </AppText>
      {flag ? (
        <AppText variant="eyebrow" color={finished ? 'success' : 'accentInk'} style={styles.flag}>
          {flag}
        </AppText>
      ) : null}
    </View>
  );
}

/** Carte d'exercice en grille : panneau média clair, nom, muscles, séries/reps et repos. */
export function ExerciseCard({ exercise, index, active, onOpen }: ExerciseCardProps) {
  const { theme, accessibility } = useTheme();
  const { colors, radii } = theme;
  const imageSource = getExerciseImage(exercise.id);
  const isTimed = exercise.reps.trim().endsWith(' s');
  const badgeLabel = exercise.id === 'gainage' || isTimed ? 'Maintien' : pad2(index + 1);
  const activeState = active ? getActiveState(active, exercise, index) : null;
  const activeStateLabel = activeState
    ? [
        activeState.finished
          ? 'terminé'
          : activeState.skipped
            ? 'passé'
            : activeState.current
              ? 'en cours'
              : null,
        `${activeState.doneCount} ${
          activeState.doneCount > 1 ? 'séries validées' : 'série validée'
        } sur ${exercise.sets}`,
      ]
        .filter(Boolean)
        .join(', ')
    : null;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Voir le détail : ${exercise.name}, ${exercise.sets} × ${exercise.reps}, repos ${exercise.rest} secondes${
        activeStateLabel ? `, ${activeStateLabel}` : ''
      }`}
      onPress={onOpen}
      testID={`exercise-card-${exercise.id}`}
      style={({ pressed }) => [
        styles.card,
        {
          padding: 6,
          borderRadius: radii['2xl'],
          backgroundColor: colors.surface,
          borderColor: theme.highContrast ? colors.lineStrong : colors.line,
        },
        theme.shadows.sm,
        pressed && (accessibility.reduceMotion ? styles.pressedReduced : styles.pressed),
      ]}>
      <View
        style={[
          styles.media,
          {
            borderRadius: radii.lg,
            backgroundColor: colors.media,
            borderColor: colors.mediaLine,
          },
        ]}>
        {imageSource !== undefined ? (
          <Image
            source={imageSource}
            style={styles.image}
            resizeMode="contain"
            accessible={false}
            accessibilityIgnoresInvertColors
          />
        ) : (
          <Ionicons name="barbell-outline" size={40} color={colors.text3} accessible={false} />
        )}
        <View
          style={[
            styles.numberBadge,
            {
              backgroundColor: colors.glass,
              borderColor: colors.line,
              borderRadius: radii.pill,
            },
          ]}>
          <AppText
            variant="footnote"
            color="text"
            style={[styles.numberText, badgeLabel === 'Maintien' ? styles.numberTextTimed : null]}
            accessible={false}>
            {badgeLabel}
          </AppText>
        </View>
      </View>

      <View style={[styles.body, { paddingHorizontal: 6, paddingTop: 12, paddingBottom: 8 }]}>
        <AppText variant="headline" numberOfLines={2} style={styles.name}>
          {exercise.name}
        </AppText>

        <View style={styles.musclesRow}>
          <Ionicons name="body-outline" size={12} color={colors.text3} accessible={false} />
          <AppText variant="footnote" color="text3" numberOfLines={1} style={styles.muscles}>
            {exercise.muscles}
          </AppText>
        </View>

        <View
          style={[
            styles.chip,
            {
              backgroundColor: colors.surface2,
              borderRadius: radii.pill,
            },
          ]}>
          <AppText variant="chip" color="text2">
            {`${exercise.sets} × ${exercise.reps}`}
          </AppText>
        </View>

        <View style={styles.restRow}>
          <Ionicons name="timer-outline" size={13} color={colors.text3} accessible={false} />
          <AppText variant="footnote" color="text3">
            {`Repos ${exercise.rest} s`}
          </AppText>
        </View>

        {active ? <ActiveState active={active} exercise={exercise} index={index} /> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    borderWidth: 1,
  },
  pressed: {
    transform: [{ scale: 0.985 }],
  },
  pressedReduced: {
    opacity: 0.85,
  },
  media: {
    width: '100%',
    aspectRatio: 1,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  numberBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderWidth: 1,
  },
  numberText: {
    fontSize: 10,
    lineHeight: 13,
    fontWeight: '700',
    letterSpacing: 0.5,
    fontVariant: ['tabular-nums'],
  },
  numberTextTimed: {
    fontSize: 10,
    letterSpacing: 0.7,
    textTransform: 'uppercase',
  },
  body: {
    paddingHorizontal: 6,
  },
  name: {
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '700',
  },
  musclesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 5,
  },
  muscles: {
    flexShrink: 1,
    fontSize: 11,
    lineHeight: 15,
  },
  chip: {
    alignSelf: 'flex-start',
    paddingHorizontal: 9,
    paddingVertical: 4,
    marginTop: 8,
  },
  restRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 7,
  },
  stateRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  dots: {
    flexDirection: 'row',
    gap: 4,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  flag: {
    marginLeft: 'auto',
    fontSize: 10,
    letterSpacing: 0.7,
  },
});
