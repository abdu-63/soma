/* eslint-disable react-hooks/immutability -- Les SharedValue Reanimated sont mutables par conception. */
import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  AccessibilityInfo,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type ImageSourcePropType,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  countDone,
  getExerciseImage,
  sessionFinished,
  timedTargetSec,
  totalSetsOf,
} from '@/domain';
import type { AppState as AppStateData, WorkoutLog } from '@/domain';
import { stateStore, useAppStateStore } from '@/storage';
import { useTheme } from '@/theme';
import { AppText, Button, ConfirmDialog, SetDots } from '@/ui';

import { CompletionView } from './CompletionView';
import {
  adjustRest,
  completeNextSet,
  completeSession,
  jumpToExercise,
  pauseHold,
  resetHold,
  resolveRest,
  skipExercise,
  toggleHold,
  toggleSetAt,
  type SessionOutcome,
} from './engine';
import { ExerciseGrid } from './ExerciseGrid';
import { playerFeedback } from './feedback';
import { completeSetLabel, restNextLabel, setsCountLabel, setsLabel, targetHint } from './format';
import { HoldTimerCard } from './HoldTimerCard';
import { showToast } from './notices';
import { RestSheet } from './RestSheet';
import { usePlayerPresence, useRestMonitor } from './restMonitor';

export interface PlayerScreenProps {
  /** Ferme le lecteur (la séance active reste conservée et reprenable). */
  onClose: () => void;
}

function announce(message: string): void {
  try {
    AccessibilityInfo.announceForAccessibility(message);
  } catch {
    // Annonce vocale indisponible dans cet environnement.
  }
}

const SKIP_LOCK_MS = 340;

function BarButton({
  icon,
  accessibilityLabel,
  accessibilityHint,
  onPress,
  testID,
}: {
  icon: 'close' | 'play-skip-forward';
  accessibilityLabel: string;
  accessibilityHint?: string;
  onPress: () => void;
  testID: string;
}) {
  const { theme, accessibility } = useTheme();
  const { colors, radii, touchTargets } = theme;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: false }}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.barButton,
        {
          width: touchTargets.iconButton,
          height: touchTargets.iconButton,
          borderRadius: radii.pill,
          backgroundColor: colors.surface,
          borderColor: theme.highContrast ? colors.lineStrong : colors.line,
        },
        pressed && !accessibility.reduceMotion && styles.barButtonPressed,
        pressed && accessibility.reduceMotion && styles.barButtonPressedReduced,
      ]}>
      <Ionicons name={icon} size={22} color={colors.text} accessible={false} />
    </Pressable>
  );
}

function MediaPanel({
  source,
  height,
  label,
}: {
  source: ImageSourcePropType | undefined;
  height: number;
  label: string;
}) {
  const { theme } = useTheme();
  const { colors, radii } = theme;
  return (
    <View
      style={[
        styles.media,
        {
          height,
          borderRadius: radii['5xl'],
          backgroundColor: colors.media,
          borderColor: theme.highContrast ? colors.lineStrong : colors.line,
        },
      ]}>
      {source !== undefined ? (
        <Image
          source={source}
          style={styles.mediaImage}
          resizeMode="contain"
          accessible
          accessibilityRole="image"
          accessibilityLabel={label}
          accessibilityIgnoresInvertColors
        />
      ) : (
        <Ionicons name="barbell-outline" size={64} color={colors.text3} accessible={false} />
      )}
    </View>
  );
}

/** Lecteur de séance : exercice courant, séries, chrono de gainage, repos et fin de séance. */
export function PlayerScreen({ onClose }: PlayerScreenProps) {
  const state = useAppStateStore(stateStore);
  const { theme, accessibility } = useTheme();
  const { colors, radii, spacing } = theme;
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const reduceMotion = accessibility.reduceMotion;
  useRestMonitor();
  usePlayerPresence();

  const active = state.active;
  const [completionLog, setCompletionLog] = useState<WorkoutLog | null>(null);
  const [skipConfirmVisible, setSkipConfirmVisible] = useState(false);
  const exitedRef = useRef(false);
  const safetyCheckedRef = useRef(false);
  const skipLockRef = useRef(0);
  const previousExerciseRef = useRef<string | null>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

  const applySessionResult = useCallback(
    (
      nextState: AppStateData,
      outcome: SessionOutcome,
      log: WorkoutLog | null,
      options: { silent?: boolean } = {}
    ) => {
      if (outcome === 'completion' && log) {
        setCompletionLog(log);
        if (!options.silent) {
          const sound = stateStore.getState().settings.sound;
          playerFeedback.haptic([20, 45, 20, 45, 30]);
          playerFeedback.playChime(true, sound);
          announce('Séance enregistrée. Bien joué.');
        }
      } else if (outcome === 'abandon') {
        showToast('Séance abandonnée');
      }
      stateStore.setState(nextState);
    },
    []
  );

  const resolveCurrentRest = useCallback(
    (skipped: boolean, options: { silent?: boolean } = {}) => {
      const current = stateStore.getState();
      if (!current.active?.rest) return;
      const result = resolveRest(current);
      if (!result.resolved) return;
      if (!skipped && !options.silent) {
        playerFeedback.haptic([18, 40, 18]);
        playerFeedback.playChime(false, current.settings.sound);
        announce('Repos terminé');
      }
      if (result.state.active && sessionFinished(result.state.active)) {
        const completed = completeSession(result.state, Date.now());
        applySessionResult(completed.state, completed.outcome, completed.log, options);
        return;
      }
      stateStore.setState(result.state);
    },
    [applySessionResult]
  );

  const closePlayer = useCallback(() => {
    const current = stateStore.getState();
    if (current.active) {
      const paused = pauseHold(current, Date.now());
      if (paused !== current) stateStore.setState(paused);
    }
    onClose();
  }, [onClose]);

  // Après abandon ou si la route est ouverte sans séance active, on revient à l'accueil.
  useEffect(() => {
    if (active) {
      exitedRef.current = false;
      return;
    }
    if (completionLog) return;
    if (exitedRef.current) return;
    exitedRef.current = true;
    onClose();
  }, [active, completionLog, onClose]);

  // Filet de sécurité : une séance déjà complète est enregistrée silencieusement.
  useEffect(() => {
    if (safetyCheckedRef.current) return;
    safetyCheckedRef.current = true;
    const current = stateStore.getState();
    if (!current.active || !sessionFinished(current.active)) return;
    const completed = completeSession(current, Date.now());
    // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronisation ponctuelle avec le magasin externe
    applySessionResult(completed.state, completed.outcome, completed.log, { silent: true });
  }, [applySessionResult]);

  // Écran allumé (P0.7) et mise en pause du chrono de tenue à la fermeture du lecteur.
  useEffect(() => {
    playerFeedback.setKeepAwake(true);
    return () => {
      playerFeedback.setKeepAwake(false);
      const current = stateStore.getState();
      if (!current.active) return;
      const paused = pauseHold(current, Date.now());
      if (paused !== current) stateStore.setState(paused);
    };
  }, []);

  const rest = active?.rest ?? null;
  const exerciseKey = active
    ? `${active.programId}:${active.session}:${active.currentIndex}`
    : null;

  const enter = useSharedValue(1);
  useEffect(() => {
    if (!exerciseKey) return;
    const previous = previousExerciseRef.current;
    previousExerciseRef.current = exerciseKey;
    if (previous === exerciseKey) return;
    scrollRef.current?.scrollTo?.({ y: 0, animated: false });
    if (previous === null || reduceMotion) {
      enter.value = 1;
      return;
    }
    enter.value = 0;
    enter.value = withTiming(1, {
      duration: theme.motion.durations.slow,
      easing: Easing.bezier(0.22, 1, 0.36, 1),
    });
  }, [exerciseKey, reduceMotion, enter, theme.motion.durations.slow]);

  const enterStyle = useAnimatedStyle(() => ({
    opacity: enter.value,
    transform: [{ translateY: (1 - enter.value) * 10 }, { scale: 0.99 + enter.value * 0.01 }],
  }));

  const handleCompleteSet = useCallback(() => {
    const current = stateStore.getState();
    if (!current.active || current.active.rest) return;
    const now = Date.now();
    const result = completeNextSet(current, now);
    if (!result.changed) return;
    playerFeedback.haptic(12);
    playerFeedback.primeAudio(current.settings.sound);
    applySessionResult(result.state, result.outcome, result.log);
  }, [applySessionResult]);

  const handleToggleSet = useCallback(
    (setIdx: number) => {
      const current = stateStore.getState();
      if (!current.active || current.active.rest) return;
      const now = Date.now();
      const result = toggleSetAt(current, setIdx, now);
      if (!result.changed) return;
      if (result.validated) {
        playerFeedback.haptic(12);
        playerFeedback.primeAudio(current.settings.sound);
      } else {
        playerFeedback.haptic(4);
      }
      applySessionResult(result.state, result.outcome, result.log);
    },
    [applySessionResult]
  );

  const handleAdjustRest = useCallback(
    (deltaSec: number) => {
      const current = stateStore.getState();
      if (!current.active?.rest) return;
      playerFeedback.haptic(5);
      const result = adjustRest(current, deltaSec, Date.now());
      if (!result.expired && result.state === current) return;
      if (result.expired && result.state.active && sessionFinished(result.state.active)) {
        const completed = completeSession(result.state, Date.now());
        applySessionResult(completed.state, completed.outcome, completed.log);
        return;
      }
      stateStore.setState(result.state);
    },
    [applySessionResult]
  );

  const handleSkipRest = useCallback(() => {
    const current = stateStore.getState();
    if (!current.active?.rest) return;
    playerFeedback.haptic(6);
    resolveCurrentRest(true);
  }, [resolveCurrentRest]);

  const handleToggleHold = useCallback(() => {
    const current = stateStore.getState();
    const currentActive = current.active;
    if (!currentActive || currentActive.rest) return;
    const exercise = currentActive.exercises[currentActive.currentIndex];
    const targetMs = timedTargetSec(exercise) * 1000;
    if (!targetMs) return;
    const now = Date.now();
    playerFeedback.haptic(5);
    playerFeedback.primeAudio(current.settings.sound);
    const next = toggleHold(current, now);
    if (next === current) return;
    stateStore.setState(next);
  }, []);

  const handleResetHold = useCallback(() => {
    const current = stateStore.getState();
    if (!current.active) return;
    playerFeedback.haptic(4);
    const next = resetHold(current);
    if (next !== current) stateStore.setState(next);
  }, []);

  const handleHoldTargetReached = useCallback(() => {
    const sound = stateStore.getState().settings.sound;
    playerFeedback.haptic([20, 35, 20]);
    playerFeedback.playChime(false, sound);
    announce('Objectif atteint');
  }, []);

  const performSkip = useCallback(() => {
    const current = stateStore.getState();
    if (!current.active || current.active.rest) return;
    const now = Date.now();
    if (performance.now() < skipLockRef.current) return;
    skipLockRef.current = performance.now() + SKIP_LOCK_MS;
    const result = skipExercise(current, now);
    if (!result.changed) return;
    playerFeedback.haptic(result.outcome === 'abandon' ? 6 : 8);
    applySessionResult(result.state, result.outcome, result.log);
  }, [applySessionResult]);

  const handleSkipPress = useCallback(() => {
    const current = stateStore.getState();
    const currentActive = current.active;
    if (!currentActive || currentActive.rest) return;
    const doneArr = currentActive.done[currentActive.currentIndex] ?? [];
    if (doneArr.some(Boolean)) {
      setSkipConfirmVisible(true);
      return;
    }
    performSkip();
  }, [performSkip]);

  const handleJump = useCallback((index: number) => {
    const current = stateStore.getState();
    const next = jumpToExercise(current, index);
    if (next === current) return;
    stateStore.setState(next);
  }, []);

  const currentExercise = active ? active.exercises[active.currentIndex] : null;

  if (completionLog) {
    return (
      <View style={[styles.root, { backgroundColor: colors.bg }]} testID="screen-player">
        <CompletionView log={completionLog} programs={state.programs} onDone={closePlayer} />
      </View>
    );
  }

  if (!active || !currentExercise) {
    return <View style={[styles.root, { backgroundColor: colors.bg }]} testID="screen-player" />;
  }

  const ex = currentExercise;
  const idx = active.currentIndex;
  const doneArr = active.done[idx] ?? [];
  const doneCount = doneArr.filter(Boolean).length;
  const firstUndone = doneArr.indexOf(false);
  const totalSets = totalSetsOf({ exercises: active.exercises });
  const doneTotal = countDone(active);
  const pct = totalSets > 0 ? (doneTotal / totalSets) * 100 : 0;
  const statusLabel = completeSetLabel(doneArr);
  const holdTargetSec = timedTargetSec(ex);
  const imageSource = getExerciseImage(ex.id);
  const mediaHeight =
    windowHeight <= 680
      ? Math.min(190, Math.max(130, windowHeight * 0.25))
      : Math.min(300, Math.max(200, windowHeight * 0.32));

  return (
    <View
      style={[styles.root, { backgroundColor: colors.bg, paddingTop: insets.top }]}
      testID="screen-player">
      <View style={[styles.head, { paddingHorizontal: spacing[12] }]}>
        <View
          style={[
            styles.bar,
            { paddingHorizontal: spacing[4], paddingBottom: spacing[12], gap: spacing[10] },
          ]}>
          <BarButton
            icon="close"
            accessibilityLabel="Mettre la séance en pause"
            accessibilityHint="Ferme le lecteur, la séance reste en cours"
            onPress={closePlayer}
            testID="player-minimize"
          />
          <View style={styles.barCopy}>
            <AppText variant="eyebrow" color="text3" align="center" style={styles.barEyebrow}>
              {`${active.sessionName} · ${idx + 1}/${active.exercises.length}`}
            </AppText>
            <AppText
              variant="bodyStrong"
              color="text"
              align="center"
              numberOfLines={1}
              testID="player-heading"
              style={styles.barTitle}>
              {ex.name}
            </AppText>
          </View>
          <BarButton
            icon="play-skip-forward"
            accessibilityLabel="Passer cet exercice"
            onPress={handleSkipPress}
            testID="player-skip"
          />
        </View>
        <View
          accessibilityRole="progressbar"
          accessibilityLabel="Progression de la séance"
          accessibilityValue={{ min: 0, max: totalSets, now: doneTotal }}
          testID="player-progress"
          style={[
            styles.progressTrack,
            {
              backgroundColor: colors.line,
              marginHorizontal: spacing[4],
              borderRadius: radii.pill,
            },
          ]}>
          <View
            style={[
              styles.progressFill,
              {
                width: `${pct}%`,
                backgroundColor: colors.accent,
                borderRadius: radii.pill,
              },
            ]}
          />
        </View>
      </View>

      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={{
          paddingHorizontal: spacing[18],
          paddingTop: spacing[14],
          paddingBottom: spacing[8],
        }}
        showsVerticalScrollIndicator={false}
        testID="player-scroll">
        <Animated.View style={enterStyle}>
          <MediaPanel source={imageSource} height={mediaHeight} label={ex.alt} />
        </Animated.View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          contentContainerStyle={{ gap: spacing[8] }}
          style={{ marginTop: spacing[12], flexGrow: 0 }}
          testID="player-thumbs">
          {active.exercises.map((exercise, index) => {
            const source = getExerciseImage(exercise.id);
            const isCurrent = index === idx;
            return (
              <View
                key={`${exercise.id}-${index}`}
                accessible={false}
                importantForAccessibility="no"
                style={[
                  styles.thumb,
                  {
                    borderRadius: radii.md,
                    backgroundColor: colors.media,
                    borderColor: isCurrent
                      ? colors.accent
                      : theme.highContrast
                        ? colors.lineStrong
                        : colors.line,
                    borderWidth: isCurrent ? 2 : 1,
                  },
                  !isCurrent && styles.thumbDim,
                ]}>
                {source !== undefined ? (
                  <Image
                    source={source}
                    style={styles.thumbImage}
                    resizeMode="contain"
                    accessible={false}
                    accessibilityIgnoresInvertColors
                  />
                ) : (
                  <Ionicons
                    name="barbell-outline"
                    size={24}
                    color={colors.text3}
                    accessible={false}
                  />
                )}
              </View>
            );
          })}
        </ScrollView>

        <View style={{ paddingHorizontal: spacing[4], paddingTop: spacing[16] }}>
          <AppText
            variant="title"
            color="text"
            accessibilityRole="header"
            style={styles.exerciseTitle}>
            {ex.name}
          </AppText>
          <AppText
            variant="callout"
            color="text3"
            style={[styles.muscles, { marginTop: spacing[6] }]}>
            {ex.muscles}
          </AppText>
          <View style={[styles.meta, { marginTop: spacing[10], gap: spacing[10] }]}>
            <View
              style={[styles.chip, { backgroundColor: colors.surface2, borderRadius: radii.pill }]}>
              <AppText variant="chip" color="text">
                {setsLabel(ex)}
              </AppText>
            </View>
            <AppText variant="footnote" color="text2" style={styles.setsCount} testID="sets-count">
              {setsCountLabel(doneCount, ex.sets)}
            </AppText>
          </View>

          {holdTargetSec > 0 ? (
            <HoldTimerCard
              key={exerciseKey ?? 'hold'}
              elapsedMs={active.hold?.elapsedMs ?? 0}
              startedAt={active.hold?.startedAt ?? 0}
              targetSec={holdTargetSec}
              running={Boolean(active.hold?.running)}
              onToggle={handleToggleHold}
              onReset={handleResetHold}
              onTargetReached={handleHoldTargetReached}
            />
          ) : null}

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
              {ex.tip}
            </AppText>
          </View>

          <View
            style={[
              styles.setsCard,
              {
                marginTop: spacing[16],
                padding: spacing[14],
                borderRadius: radii.xl,
                backgroundColor: colors.surface,
                borderColor: theme.highContrast ? colors.lineStrong : colors.line,
              },
            ]}>
            <View style={styles.setsHead}>
              <AppText variant="eyebrow" color="text3" style={styles.sectionLabel}>
                Séries
              </AppText>
            </View>
            <SetDots sets={doneArr} exerciseName={ex.name} onToggle={handleToggleSet} />
            <AppText
              variant="footnote"
              color="text3"
              style={[styles.setsHint, { marginTop: spacing[10] }]}>
              {`${targetHint(ex)} · repos ${ex.rest} s entre les séries. Tape un rond pour corriger.`}
            </AppText>
          </View>

          <ExerciseGrid active={active} onJump={handleJump} />
        </View>
      </ScrollView>

      <View
        style={[
          styles.foot,
          {
            paddingHorizontal: spacing[18],
            paddingTop: spacing[10],
            paddingBottom: spacing[16] + insets.bottom,
            backgroundColor: colors.surface,
            borderTopColor: colors.line,
          },
        ]}>
        <Button
          variant="primary"
          block
          label={statusLabel}
          disabled={firstUndone < 0}
          onPress={handleCompleteSet}
          testID="complete-set-button"
          icon={
            <Ionicons name="checkmark" size={18} color={colors.accentContrast} accessible={false} />
          }
        />
      </View>

      <RestSheet
        visible={rest !== null}
        endsAt={rest?.endsAt ?? 0}
        totalMs={rest?.totalMs ?? 0}
        nextLabel={rest ? restNextLabel(active) : ''}
        onSkip={handleSkipRest}
        onAdjust={handleAdjustRest}
      />

      <ConfirmDialog
        visible={skipConfirmVisible}
        title="Passer cet exercice ?"
        description="Les séries déjà validées restent comptées."
        confirmLabel="Passer"
        cancelLabel="Continuer"
        onCancel={() => setSkipConfirmVisible(false)}
        onConfirm={() => {
          setSkipConfirmVisible(false);
          performSkip();
        }}
        testID="skip-confirm"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  head: {
    flexShrink: 0,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  barCopy: {
    flex: 1,
    minWidth: 0,
  },
  barButton: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  barButtonPressed: {
    transform: [{ scale: 0.94 }],
  },
  barButtonPressedReduced: {
    opacity: 0.72,
  },
  barEyebrow: {
    fontSize: 10,
    letterSpacing: 0.85,
  },
  barTitle: {
    marginTop: 2,
    fontSize: 17,
    lineHeight: 21,
    fontWeight: '700',
  },
  progressTrack: {
    height: 4,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
  },
  scroll: {
    flex: 1,
  },
  media: {
    width: '100%',
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mediaImage: {
    width: '100%',
    height: '100%',
  },
  thumb: {
    width: 60,
    height: 60,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 3,
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  thumbDim: {
    opacity: 0.55,
  },
  exerciseTitle: {
    fontSize: 26,
    lineHeight: 29,
    letterSpacing: -0.8,
  },
  meta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  muscles: {
    flexShrink: 1,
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
  setsCard: {
    borderWidth: 1,
  },
  setsHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  sectionLabel: {
    fontSize: 10,
    letterSpacing: 0.9,
  },
  setsCount: {
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  setsHint: {
    lineHeight: 18,
  },
  foot: {
    flexShrink: 0,
    borderTopWidth: 1,
  },
});
