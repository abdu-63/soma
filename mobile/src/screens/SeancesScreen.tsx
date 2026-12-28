import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import {
  PRESET_PROGRAM_ID,
  countDone,
  findResolvedProgram,
  isPresetProgramId,
  isPresetSessionFor,
  nextSuggestedFromHistory,
  presetDefinition,
  presetProgramNote,
  presetSession,
  presetSessionBadge,
  resolveAppStateSession,
  sessionTitleFromName,
  totalSetsOf,
} from '@/domain';
import type { Exercise, WorkoutLog } from '@/domain';
import { useToastMessage } from '@/player/notices';
import { useTheme } from '@/theme';
import {
  AppText,
  Button,
  CreditText,
  ProgressRing,
  Screen,
  SegmentedControl,
  Surface,
  Toast,
} from '@/ui';

import {
  clearProgramSelection,
  goToExercise,
  selectSession,
  startOrResumeWorkout,
  useAppState,
} from './appState';
import { ExerciseCard } from './ExerciseCard';
import { ExerciseDetailSheet } from './ExerciseDetailSheet';
import {
  DAY_LETTERS,
  WEEK_GOAL,
  addDays,
  sameDay,
  startOfDay,
  startOfWeek,
  weeklyDoneCount,
} from './progressData';

export interface SeancesScreenProps {
  /** Ouvre le lecteur une fois la séance active créée ou reprise. */
  onStart?: (sessionId: string) => void;
  /** Ouvre la liste des programmes prédéfini et personnalisés. */
  onOpenPrograms?: () => void;
  /** Ouvre le coach IA (`/coach`, compte connecté + consentement). */
  onOpenCoach?: () => void;
}

interface DetailState {
  index: number;
  programId: string;
  sessionId: string;
  sessionName: string;
  exercises: Exercise[];
}

const ACTIVITY_WEEKS = 4;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

interface ActivityDay {
  key: number;
  done: boolean;
  isToday: boolean;
}

function buildHomeStats(history: readonly WorkoutLog[], now: number = Date.now()) {
  const today = startOfDay(now);
  const weekDone = weeklyDoneCount(history, now);
  const activityWeeks = Array.from({ length: ACTIVITY_WEEKS }, (_, weekIndex) => {
    const weekStart = addDays(startOfWeek(now), (weekIndex - (ACTIVITY_WEEKS - 1)) * 7);
    return Array.from({ length: 7 }, (_, dayIndex): ActivityDay => {
      const date = addDays(weekStart, dayIndex);
      return {
        key: date.getTime(),
        done: history.some((log) => sameDay(new Date(log.finishedAt), date)),
        isToday: sameDay(date, today),
      };
    });
  });
  const weekAgo = now - WEEK_MS;
  const setsLast7Days = history.reduce(
    (total, log) =>
      log.finishedAt >= weekAgo && log.finishedAt <= now
        ? total + (Number(log.setsDone) || 0)
        : total,
    0
  );
  return { weekDone, activityWeeks, setsLast7Days };
}

export function SeancesScreen({ onStart, onOpenPrograms, onOpenCoach }: SeancesScreenProps = {}) {
  const { theme, accessibility } = useTheme();
  const { colors, radii, spacing } = theme;
  const state = useAppState();
  const toastMessage = useToastMessage();
  const [detail, setDetail] = useState<DetailState | null>(null);

  const resolved = resolveAppStateSession(state);
  const active = state.active;
  const isCustom = resolved.kind === 'custom';
  const presetProgramId = isPresetProgramId(state.selectedProgramId)
    ? state.selectedProgramId
    : PRESET_PROGRAM_ID;
  const presetSessions = presetDefinition(presetProgramId)?.sessions ?? [];
  const suggested = nextSuggestedFromHistory(state.history, presetProgramId);
  const { weekDone, activityWeeks, setsLast7Days } = buildHomeStats(state.history);
  const activityDoneDays = activityWeeks.reduce(
    (total, week) => total + week.filter((day) => day.done).length,
    0
  );
  const totalSets = totalSetsOf({ exercises: resolved.exercises });
  const doneSets = active ? countDone(active) : 0;
  const progressPercent = totalSets > 0 ? Math.round((doneSets / totalSets) * 100) : 0;

  const sessionLetter =
    resolved.kind === 'custom'
      ? resolved.sessionName.trim().charAt(0).toUpperCase() || '•'
      : presetSessionBadge(resolved.programId, resolved.sessionId);

  const eyebrow = active
    ? 'Séance en cours'
    : isCustom
      ? 'Séance sélectionnée'
      : resolved.sessionId === suggested
        ? 'Prochaine séance'
        : 'Séance au choix';
  const meta = active
    ? 'Reprends quand tu veux'
    : `${resolved.exercises.length} exercice${resolved.exercises.length > 1 ? 's' : ''} · ${totalSets} série${totalSets > 1 ? 's' : ''}${
        resolved.exercises.length > 0 ? ` · ~${resolved.estimateMinutes} min` : ''
      }`;
  const buttonLabel = active
    ? 'Reprendre la séance'
    : isCustom
      ? 'Commencer la séance'
      : `Commencer ${resolved.sessionName}`;
  const sessionFocus =
    resolved.kind === 'preset'
      ? presetSession(resolved.programId, resolved.sessionId)?.subtitle
      : undefined;
  const canStart = active !== null || resolved.exercises.length > 0;

  const detailExercise = detail ? (detail.exercises[detail.index] ?? null) : null;
  const detailTotal = detail ? detail.exercises.length : 0;
  const detailActive =
    detail &&
    state.active &&
    detail.programId === state.active.programId &&
    detail.sessionId === state.active.session
      ? state.active
      : null;
  const selectedCustomProgram = !isPresetProgramId(state.selectedProgramId)
    ? findResolvedProgram(state.selectedProgramId, state.programs)
    : null;
  const selectedCustomSession =
    selectedCustomProgram?.sessions.find(
      (candidate) => candidate.id === state.selectedProgramSessionId
    ) ?? null;

  const handleStart = () => {
    if (active) {
      onStart?.(active.session);
      return;
    }
    if (resolved.exercises.length === 0) return;
    const target = startOrResumeWorkout({
      programId: resolved.programId,
      sessionId: resolved.sessionId,
    });
    onStart?.(target);
  };

  const handleDetailContinue = () => {
    if (!detail) return;
    const target = goToExercise(detail.index);
    setDetail(null);
    if (target) onStart?.(target);
  };

  return (
    <>
      <Screen testID="screen-seances">
        <View style={[styles.headerRow, { paddingHorizontal: spacing[4], paddingTop: spacing[4] }]}>
          <View style={styles.headerCopy}>
            <AppText variant="eyebrow" color="text3">
              Soma
            </AppText>
            <AppText
              variant="pageTitle"
              accessibilityRole="header"
              style={{ marginTop: spacing[2] }}>
              Séances
            </AppText>
          </View>
          {onOpenPrograms || onOpenCoach ? (
            <View style={styles.headerActions}>
              {onOpenCoach ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Coach IA"
                  accessibilityHint="Ouvre le coach IA, réservé aux comptes connectés avec consentement"
                  onPress={onOpenCoach}
                  testID="open-coach-button"
                  hitSlop={6}
                  style={({ pressed }) => [
                    styles.roundButton,
                    {
                      backgroundColor: pressed ? colors.surface2 : colors.surface,
                      borderColor: theme.highContrast ? colors.lineStrong : colors.line,
                    },
                    pressed &&
                      (accessibility.reduceMotion ? styles.pressedReduced : styles.pressed),
                  ]}>
                  <Ionicons
                    name="chatbubbles-outline"
                    size={21}
                    color={colors.text}
                    accessible={false}
                  />
                </Pressable>
              ) : null}
              {onOpenPrograms ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Programmes"
                  accessibilityHint="Ouvre la liste des programmes prédéfini et personnalisés"
                  onPress={onOpenPrograms}
                  testID="open-programs-button"
                  hitSlop={6}
                  style={({ pressed }) => [
                    styles.roundButton,
                    {
                      backgroundColor: pressed ? colors.surface2 : colors.surface,
                      borderColor: theme.highContrast ? colors.lineStrong : colors.line,
                    },
                    pressed &&
                      (accessibility.reduceMotion ? styles.pressedReduced : styles.pressed),
                  ]}>
                  <Ionicons
                    name="albums-outline"
                    size={22}
                    color={colors.text}
                    accessible={false}
                  />
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </View>

        {selectedCustomProgram && selectedCustomSession ? (
          <Surface
            tone="muted"
            padding={16}
            radius="4xl"
            testID="custom-selection-banner"
            style={{ marginTop: spacing[12] }}>
            <AppText variant="eyebrow" color="accentInk">
              Programme personnalisé sélectionné
            </AppText>
            <AppText variant="bodyStrong" style={{ marginTop: spacing[4] }}>
              {selectedCustomProgram.name}
            </AppText>
            <AppText variant="footnote" color="text2" style={{ marginTop: 2 }}>
              {`${selectedCustomSession.name} · ${selectedCustomSession.exercises.length} exercice${
                selectedCustomSession.exercises.length > 1 ? 's' : ''
              }`}
            </AppText>
            {selectedCustomSession.exercises.length === 0 ? (
              <AppText variant="footnote" color="text3" style={{ marginTop: spacing[6] }}>
                Ajoute au moins un exercice pour commencer cette séance.
              </AppText>
            ) : null}
            <Button
              label="Revenir aux programmes prédéfinis"
              variant="soft"
              onPress={clearProgramSelection}
              disabled={active !== null}
              accessibilityHint={
                active
                  ? 'Termine ou abandonne la séance en cours avant de changer de programme'
                  : undefined
              }
              testID="clear-program-selection"
              block
              style={{ marginTop: spacing[10] }}
            />
          </Surface>
        ) : null}

        <View
          style={[
            styles.cardsRow,
            {
              marginTop: selectedCustomProgram && selectedCustomSession ? spacing[12] : spacing[18],
            },
          ]}>
          <Surface padding={16} radius="3xl" style={styles.halfCard}>
            <View accessible={false} importantForAccessibility="no-hide-descendants">
              <ProgressRing
                progress={weekDone / WEEK_GOAL}
                size={56}
                strokeWidth={5}
                color={colors.accent}
                trackColor={colors.lineStrong}>
                <AppText variant="title" color="text" style={styles.ringLetter} accessible={false}>
                  {sessionLetter}
                </AppText>
              </ProgressRing>
            </View>
            <AppText variant="eyebrow" color="text3" style={{ marginTop: spacing[14] }}>
              {eyebrow}
            </AppText>
            <AppText
              variant="heroTitle"
              color="text"
              accessibilityRole="header"
              testID="hero-title"
              numberOfLines={2}
              adjustsFontSizeToFit
              minimumFontScale={0.65}
              style={[styles.heroCardTitle, { marginTop: spacing[6] }]}>
              {resolved.sessionName}
            </AppText>
            <AppText
              variant="callout"
              color="text2"
              testID="hero-meta"
              style={{ marginTop: spacing[6] }}>
              {meta}
            </AppText>
            {sessionFocus ? (
              <AppText variant="footnote" color="text3" style={{ marginTop: spacing[4] }}>
                {sessionFocus}
              </AppText>
            ) : null}
          </Surface>

          <Surface
            padding={16}
            radius="3xl"
            accessible
            accessibilityLabel={`${weekDone} séance${weekDone > 1 ? 's' : ''} sur ${WEEK_GOAL} cette semaine`}
            style={[styles.halfCard, styles.statCard]}>
            <View style={styles.statTopRow}>
              <AppText
                variant="statValue"
                color="text"
                style={styles.statBig}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.65}
                accessible={false}>
                {`${weekDone}/${WEEK_GOAL}`}
              </AppText>
              <Ionicons
                name="stats-chart-outline"
                size={18}
                color={colors.text3}
                accessible={false}
              />
            </View>
            <AppText
              variant="callout"
              color="text2"
              style={{ marginTop: spacing[10] }}
              accessible={false}>
              Séances cette semaine
            </AppText>
          </Surface>
        </View>

        <Surface padding={18} radius="3xl" style={{ marginTop: spacing[12] }}>
          <AppText variant="title" accessibilityRole="header" style={styles.cardTitle}>
            Activité
          </AppText>
          <View
            accessible
            accessibilityRole="image"
            accessibilityLabel={`Activité des ${ACTIVITY_WEEKS} dernières semaines : ${activityDoneDays} jour${
              activityDoneDays > 1 ? 's' : ''
            } avec séance, aujourd’hui cerclé`}
            style={{ marginTop: spacing[14] }}>
            <View
              style={styles.activityRow}
              accessible={false}
              importantForAccessibility="no-hide-descendants">
              {DAY_LETTERS.map((letter, index) => (
                <View key={index} style={styles.activityCell}>
                  <AppText
                    variant="footnote"
                    color="text3"
                    style={styles.activityLetter}
                    accessible={false}>
                    {letter}
                  </AppText>
                </View>
              ))}
            </View>
            {activityWeeks.map((week, weekIndex) => (
              <View
                key={weekIndex}
                style={[styles.activityRow, { marginTop: spacing[8] }]}
                accessible={false}>
                {week.map((day) => (
                  <View key={day.key} style={styles.activityCell} accessible={false}>
                    <View
                      style={[
                        styles.activityDotWrap,
                        day.isToday ? { borderWidth: 1.5, borderColor: colors.text3 } : null,
                      ]}>
                      {day.done ? (
                        <View style={[styles.activityDot, { backgroundColor: colors.accent }]} />
                      ) : day.isToday ? null : (
                        <View style={[styles.activityDot, { backgroundColor: colors.text3 }]} />
                      )}
                    </View>
                  </View>
                ))}
              </View>
            ))}
          </View>
          <View
            style={styles.legendRow}
            accessible={false}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants">
            <View style={[styles.legendDot, { backgroundColor: colors.accent }]} />
            <AppText variant="footnote" color="text3">
              Séance
            </AppText>
            <View style={[styles.legendRing, { borderColor: colors.text3 }]} />
            <AppText variant="footnote" color="text3">
              Aujourd’hui
            </AppText>
          </View>
        </Surface>

        <Surface padding={18} radius="3xl" style={{ marginTop: spacing[12] }}>
          <View style={styles.volumeRow}>
            <View style={styles.volumeCopy}>
              <AppText variant="headline" style={styles.volumeTitle}>
                Séries cette semaine
              </AppText>
              <AppText variant="footnote" color="text3" style={{ marginTop: 2 }}>
                7 derniers jours
              </AppText>
            </View>
            <View style={[styles.volumeDivider, { backgroundColor: colors.line }]} />
            <View style={styles.volumeValueRow}>
              <AppText variant="statValue" color="text" style={styles.volumeValue}>
                {String(setsLast7Days)}
              </AppText>
              <AppText variant="callout" color="text2" style={styles.volumeUnit}>
                séries
              </AppText>
            </View>
          </View>
        </Surface>

        <Surface padding={18} radius="3xl" style={{ marginTop: spacing[12] }}>
          {active ? (
            <View style={styles.progressBlock}>
              <View style={styles.progressRow}>
                <AppText variant="footnote" color="text2" style={{ fontWeight: '600' }}>
                  Séries validées
                </AppText>
                <AppText variant="footnote" color="text2" style={{ fontWeight: '600' }}>
                  <AppText variant="footnote" color="text" style={{ fontWeight: '700' }}>
                    {doneSets}
                  </AppText>
                  {` / ${totalSets}`}
                </AppText>
              </View>
              <View
                testID="hero-progress"
                accessibilityRole="progressbar"
                accessibilityLabel="Progression de la séance en cours"
                accessibilityValue={{ min: 0, max: totalSets, now: doneSets }}
                style={[
                  styles.progressTrack,
                  {
                    marginTop: 9,
                    backgroundColor: colors.line,
                    borderRadius: radii.pill,
                  },
                ]}>
                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${progressPercent}%`,
                      backgroundColor: colors.accent,
                      borderRadius: radii.pill,
                    },
                  ]}
                />
              </View>
            </View>
          ) : null}

          <Button
            variant="hero"
            block
            label={buttonLabel}
            onPress={handleStart}
            disabled={!canStart}
            accessibilityHint={
              canStart
                ? 'Ouvre le lecteur de séance'
                : 'Ajoute au moins un exercice pour commencer cette séance'
            }
            testID="start-workout-button"
            icon={
              <View
                accessible={false}
                style={[
                  styles.playBadge,
                  { backgroundColor: colors.heroButtonInk, borderRadius: radii.pill },
                ]}>
                <Ionicons
                  name="play"
                  size={12}
                  color={colors.heroButton}
                  style={{ marginLeft: 1 }}
                  accessible={false}
                />
              </View>
            }
            style={{ marginTop: active ? spacing[16] : 0 }}
          />
          <AppText
            variant="footnote"
            color="text3"
            align="center"
            style={{ marginTop: spacing[8] }}>
            La séance reste en cours même si tu fermes l’app.
          </AppText>
        </Surface>

        <View style={{ marginTop: spacing[22] }}>
          <SegmentedControl
            options={presetSessions.map((session) => ({
              value: session.id,
              label: session.title,
              sublabel: `${session.exercises.length} exercices`,
              testID: `seg-${session.id}`,
            }))}
            value={
              state.active &&
              state.active.programId === presetProgramId &&
              isPresetSessionFor(presetProgramId, state.active.session)
                ? state.active.session
                : isPresetSessionFor(presetProgramId, state.selectedSession)
                  ? state.selectedSession
                  : (presetSessions[0]?.id ?? 'A')
            }
            onChange={selectSession}
            disabled={state.active !== null}
            accessibilityLabel="Choisir une séance"
            testID="session-segmented"
          />
          <AppText
            variant="footnote"
            color="text3"
            align="center"
            style={{ marginTop: spacing[10] }}>
            {presetProgramNote(presetProgramId) ??
              '5 min d’échauffement avant chaque séance · repos 60–90 s'}
          </AppText>
        </View>

        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            gap: 4,
            marginTop: spacing[26],
            marginHorizontal: spacing[4],
            marginBottom: spacing[12],
          }}>
          <AppText
            variant="title"
            accessibilityRole="header"
            style={{ fontSize: 22, lineHeight: 25, letterSpacing: -0.6 }}>
            {resolved.sessionName}
          </AppText>
          <AppText variant="footnote" color="text3" testID="list-count">
            {`${resolved.exercises.length} exercices · ${totalSets} séries`}
          </AppText>
        </View>

        {resolved.exercises.length === 0 ? (
          <Surface tone="muted" padding={16} radius="4xl" testID="empty-session-list">
            <AppText variant="footnote" color="text3" align="center">
              Aucun exercice dans cette séance pour l’instant.
            </AppText>
          </Surface>
        ) : (
          <View style={styles.grid}>
            {resolved.exercises.map((exercise, index) => (
              <View key={`${exercise.id}-${index}`} style={styles.gridCell}>
                <ExerciseCard
                  exercise={exercise}
                  index={index}
                  active={active}
                  onOpen={() =>
                    setDetail({
                      index,
                      programId: resolved.programId,
                      sessionId: resolved.sessionId,
                      sessionName:
                        resolved.kind === 'custom'
                          ? sessionTitleFromName(resolved.sessionName)
                          : resolved.sessionName,
                      exercises: resolved.exercises,
                    })
                  }
                />
              </View>
            ))}
          </View>
        )}

        <CreditText />
      </Screen>

      <ExerciseDetailSheet
        visible={detail !== null}
        exercise={detailExercise}
        session={detail?.sessionId ?? null}
        sessionLabel={detail?.sessionName}
        programId={detail?.programId}
        index={detail?.index ?? 0}
        total={detailTotal}
        active={detailActive}
        onContinue={handleDetailContinue}
        onClose={() => setDetail(null)}
      />
      <Toast message={toastMessage} />
    </>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 16,
  },
  headerCopy: {
    flex: 1,
    minWidth: 0,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  roundButton: {
    flexShrink: 0,
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  pressed: {
    transform: [{ scale: 0.94 }],
  },
  pressedReduced: {
    opacity: 0.72,
  },
  cardsRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 12,
  },
  halfCard: {
    flex: 1,
    minWidth: 0,
  },
  statCard: {
    justifyContent: 'space-between',
  },
  ringLetter: {
    fontSize: 20,
    lineHeight: 22,
    letterSpacing: -0.6,
  },
  heroCardTitle: {
    fontSize: 24,
    lineHeight: 27,
    letterSpacing: -0.8,
  },
  statTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  statBig: {
    fontSize: 40,
    lineHeight: 44,
    letterSpacing: -1.5,
    fontVariant: ['tabular-nums'],
  },
  cardTitle: {
    fontSize: 20,
    lineHeight: 24,
    letterSpacing: -0.5,
  },
  activityRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  activityCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activityLetter: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
  },
  activityDotWrap: {
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activityDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 14,
  },
  legendDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  legendRing: {
    width: 11,
    height: 11,
    borderRadius: 5.5,
    borderWidth: 1.5,
    marginLeft: 8,
  },
  volumeRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  volumeCopy: {
    flex: 1,
    minWidth: 0,
  },
  volumeTitle: {
    fontSize: 18,
    lineHeight: 22,
  },
  volumeDivider: {
    width: 1,
    alignSelf: 'stretch',
    marginHorizontal: 12,
  },
  volumeValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  volumeValue: {
    fontSize: 36,
    lineHeight: 40,
    letterSpacing: -1.3,
    fontVariant: ['tabular-nums'],
  },
  volumeUnit: {
    fontSize: 15,
  },
  progressBlock: {
    marginBottom: 0,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
  },
  progressTrack: {
    height: 5,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
  },
  playBadge: {
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  gridCell: {
    flexGrow: 1,
    flexBasis: '47%',
  },
});
