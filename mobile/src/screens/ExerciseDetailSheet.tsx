import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Image, StyleSheet, View, useWindowDimensions } from 'react-native';

import { getExerciseImage } from '@/domain';
import type { ActiveWorkout, Exercise } from '@/domain';
import { useTheme } from '@/theme';
import { AppText, BottomSheet, Button } from '@/ui';

export interface ExerciseDetailSheetProps {
  visible: boolean;
  exercise: Exercise | null;
  /** Identifiant de la séance affichée (A/B ou id personnalisé). */
  session: string | null;
  /** Libellé affiché de la séance (« Séance A », nom personnalisé…). */
  sessionLabel?: string;
  /** Programme de la séance affichée, pour vérifier la séance active. */
  programId?: string;
  index: number;
  total: number;
  /** Séance active si elle correspond à la séance affichée. */
  active?: ActiveWorkout | null;
  onContinue?: () => void;
  onClose: () => void;
}

interface DetailSnapshot {
  exercise: Exercise;
  session: string;
  sessionLabel: string;
  programId: string;
  index: number;
  total: number;
}

/** Fiche exercice en feuille modale (`.sheet-detail`). */
export function ExerciseDetailSheet({
  visible,
  exercise,
  session,
  sessionLabel,
  programId = '',
  index,
  total,
  active = null,
  onContinue,
  onClose,
}: ExerciseDetailSheetProps) {
  const { theme } = useTheme();
  const { colors, radii, spacing } = theme;
  const { height: windowHeight } = useWindowDimensions();
  const label = sessionLabel ?? (session ? `Séance ${session}` : '');
  const [last, setLast] = useState<DetailSnapshot | null>(() =>
    exercise && session ? { exercise, session, sessionLabel: label, programId, index, total } : null
  );

  useEffect(() => {
    if (!exercise || !session) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- conserve le dernier exercice pendant l'animation de sortie
    setLast({ exercise, session, sessionLabel: label, programId, index, total });
  }, [exercise, session, label, programId, index, total]);

  const shown: DetailSnapshot | null =
    exercise && session
      ? { exercise, session, sessionLabel: label, programId, index, total }
      : last;

  if (!shown) return null;

  const shownExercise = shown.exercise;
  const shownSession = shown.session;
  const shownIndex = shown.index;
  const shownTotal = shown.total;
  const mediaHeight = Math.min(Math.max(windowHeight * 0.36, 200), 330);
  const imageSource = getExerciseImage(shownExercise.id);
  const canGo =
    active !== null &&
    active.session === shownSession &&
    (shown.programId.length === 0 || active.programId === shown.programId) &&
    !active.done[shownIndex]?.every(Boolean) &&
    !active.rest;
  const isCurrent = Boolean(
    active &&
    active.session === shownSession &&
    (shown.programId.length === 0 || active.programId === shown.programId) &&
    active.currentIndex === shownIndex &&
    !active.skipped[shownIndex]
  );

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      accessibilityLabel={`Fiche exercice : ${shownExercise.name}`}
      closeLabel="Fermer la fiche"
      testID="exercise-detail-sheet">
      <View
        style={[
          styles.media,
          {
            height: mediaHeight,
            borderRadius: radii['3xl'],
            backgroundColor: colors.surface,
            borderColor: theme.highContrast ? colors.lineStrong : colors.line,
          },
        ]}>
        {imageSource !== undefined ? (
          <Image
            source={imageSource}
            style={styles.image}
            resizeMode="contain"
            accessible
            accessibilityRole="image"
            accessibilityLabel={shownExercise.alt}
            accessibilityIgnoresInvertColors
          />
        ) : (
          <Ionicons name="barbell-outline" size={64} color={colors.text3} accessible={false} />
        )}
      </View>

      <View style={{ paddingTop: spacing[18], paddingHorizontal: spacing[4] }}>
        <AppText variant="eyebrow" color="accentInk">
          {`${shown.sessionLabel} · Exercice ${shownIndex + 1} sur ${shownTotal}`}
        </AppText>
        <AppText
          variant="title"
          accessibilityRole="header"
          style={{ marginTop: spacing[6], fontSize: 28, lineHeight: 30, letterSpacing: -0.9 }}>
          {shownExercise.name}
        </AppText>

        <View style={[styles.chips, { marginTop: spacing[10] }]}>
          <View
            style={[styles.chip, { backgroundColor: colors.accentSoft, borderRadius: radii.pill }]}>
            <AppText variant="chip" color="text">
              {`${shownExercise.sets} × ${shownExercise.reps}`}
            </AppText>
          </View>
          <View
            style={[
              styles.chip,
              {
                backgroundColor: colors.surface2,
                borderColor: theme.highContrast ? colors.lineStrong : colors.line,
                borderRadius: radii.pill,
                borderWidth: 1,
              },
            ]}>
            <AppText variant="chip" color="text2">
              {`Repos ${shownExercise.rest} s`}
            </AppText>
          </View>
        </View>

        <AppText variant="callout" color="text3" style={{ marginTop: spacing[8], fontSize: 13 }}>
          {shownExercise.muscles}
        </AppText>

        <View
          style={[
            styles.callout,
            {
              marginTop: spacing[16],
              paddingHorizontal: spacing[14],
              paddingVertical: spacing[12],
              borderRadius: radii.lg,
              backgroundColor: colors.surface2,
              borderColor: theme.highContrast ? colors.lineStrong : colors.line,
            },
          ]}>
          <Ionicons
            name="sparkles-outline"
            size={19}
            color={colors.accentInk}
            style={{ marginTop: 1 }}
            accessible={false}
          />
          <AppText variant="callout" color="text2" style={styles.calloutText}>
            <AppText variant="callout" style={{ fontWeight: '700' }}>
              Conseil.{' '}
            </AppText>
            {shownExercise.tip}
          </AppText>
        </View>

        <View style={{ marginTop: spacing[20], gap: spacing[10] }}>
          {canGo && onContinue ? (
            <Button
              variant="primary"
              block
              label={isCurrent ? 'Continuer la séance' : 'Faire cet exercice maintenant'}
              onPress={onContinue}
              testID="detail-continue-button"
              icon={
                <Ionicons name="play" size={16} color={colors.accentContrast} accessible={false} />
              }
            />
          ) : null}
          <Button
            variant="soft"
            block
            label="Fermer"
            onPress={onClose}
            testID="detail-close-button"
          />
        </View>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  media: {
    width: '100%',
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  callout: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderWidth: 1,
  },
  calloutText: {
    flex: 1,
  },
});
