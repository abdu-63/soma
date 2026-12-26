import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';

import { MAX_HOLD_MS, fmtHold } from '@/domain';
import { useTheme } from '@/theme';
import { AppText, Button, ProgressRing, Surface } from '@/ui';

import { holdStatusLabel, holdToggleLabel } from './format';
import { HOLD_RING_SIZE, HOLD_RING_STROKE, holdRingProgress } from './rings';

export interface HoldTimerCardProps {
  elapsedMs: number;
  startedAt: number;
  targetSec: number;
  running: boolean;
  onToggle: () => void;
  onReset: () => void;
  onTargetReached?: () => void;
}

/** Chrono de tenue intégré au lecteur (gainage) : anneau, temps, statut et commandes. */
export function HoldTimerCard({
  elapsedMs,
  startedAt,
  targetSec,
  running,
  onToggle,
  onReset,
  onTargetReached,
}: HoldTimerCardProps) {
  const { theme } = useTheme();
  const { colors, spacing } = theme;
  const targetMs = targetSec * 1000;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!running) return;
    const tick = () => setNow(Date.now());
    const interval = setInterval(tick, 100);
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') tick();
    });
    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, [running]);

  const liveElapsed =
    running && startedAt > 0
      ? Math.min(elapsedMs + Math.max(0, now - startedAt), MAX_HOLD_MS)
      : elapsedMs;
  const progress = holdRingProgress(liveElapsed, targetMs);
  const reached = targetMs > 0 && liveElapsed >= targetMs;
  const status = holdStatusLabel(liveElapsed, targetSec, running);
  const toggleLabel = holdToggleLabel(running, liveElapsed);
  const resetDisabled = !(liveElapsed > 0 || running);
  const percent = Math.round(progress * 100);
  const reachedRef = useRef(reached);

  useEffect(() => {
    if (!reached) {
      reachedRef.current = false;
      return;
    }
    if (reachedRef.current) return;
    reachedRef.current = true;
    onTargetReached?.();
  }, [reached, onTargetReached]);

  return (
    <Surface padding={16} radius="3xl" style={{ marginTop: spacing[16] }} testID="hold-card">
      <View style={styles.head}>
        <AppText variant="eyebrow" color="text3" style={styles.sectionLabel}>
          Chrono de tenue
        </AppText>
        <AppText variant="footnote" color="text2" style={styles.goal} testID="hold-goal">
          {`Objectif ${targetSec} s`}
        </AppText>
      </View>

      <View style={[styles.main, { marginTop: spacing[12], gap: spacing[16] }]}>
        <View style={{ width: HOLD_RING_SIZE, height: HOLD_RING_SIZE }}>
          <ProgressRing
            progress={progress}
            size={HOLD_RING_SIZE}
            strokeWidth={HOLD_RING_STROKE}
            color={colors.accent}
            trackColor={colors.lineStrong}
            accessibilityLabel={`Anneau de tenue : ${fmtHold(liveElapsed)} sur ${targetSec} s (${percent} %)`}
          />
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.clockCenter]}>
            <AppText
              variant="statValue"
              color="text"
              accessibilityRole="timer"
              accessibilityLabel={`Temps de tenue : ${fmtHold(liveElapsed)}`}
              testID="hold-time"
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
              maxFontSizeMultiplier={1.4}
              style={styles.clock}>
              {fmtHold(liveElapsed)}
            </AppText>
          </View>
        </View>

        <View style={[styles.side, { gap: spacing[10] }]}>
          <AppText
            variant="subhead"
            color={reached ? 'accentInk' : 'text3'}
            accessibilityLiveRegion={reached ? 'none' : 'polite'}
            testID="hold-status"
            style={styles.status}>
            {status}
          </AppText>
          <View style={[styles.actions, { gap: spacing[8] }]}>
            <Button
              variant="primary"
              label={toggleLabel}
              onPress={onToggle}
              testID="hold-toggle"
              style={styles.holdButton}
              icon={
                <Ionicons
                  name={running ? 'pause' : 'play'}
                  size={16}
                  color={colors.accentContrast}
                  accessible={false}
                />
              }
            />
            <Button
              variant="soft"
              label="Réinitialiser"
              onPress={onReset}
              disabled={resetDisabled}
              testID="hold-reset"
              style={styles.holdButton}
              icon={<Ionicons name="refresh" size={16} color={colors.text} accessible={false} />}
            />
          </View>
        </View>
      </View>
    </Surface>
  );
}

const styles = StyleSheet.create({
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  sectionLabel: {
    fontSize: 10,
    letterSpacing: 0.9,
  },
  goal: {
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  main: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  clockCenter: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  clock: {
    fontSize: 32,
    lineHeight: 34,
    letterSpacing: -1.2,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  side: {
    flex: 1,
    minWidth: 0,
  },
  status: {
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  holdButton: {
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
});
