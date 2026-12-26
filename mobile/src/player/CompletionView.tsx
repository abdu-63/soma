/* eslint-disable react-hooks/immutability -- Les SharedValue Reanimated sont mutables par conception. */
import { Ionicons } from '@expo/vector-icons';
import { useEffect } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PRESET_PROGRAM_ID, fmtDuration, logSessionTitle, suggestNextSession } from '@/domain';
import type { CustomProgram, WorkoutLog } from '@/domain';
import { useTheme } from '@/theme';
import { AppText, Button, ProgressRing, Surface } from '@/ui';

import { formatFinishedWhen } from './format';

export interface CompletionViewProps {
  log: WorkoutLog;
  /** Programmes locaux pour suggérer la séance suivante d'un programme personnalisé. */
  programs?: readonly CustomProgram[];
  onDone: () => void;
}

function StatTile({ value, label }: { value: string; label: string }) {
  const { theme } = useTheme();
  const { spacing } = theme;
  return (
    <Surface
      padding={14}
      radius="3xl"
      style={[styles.stat, { paddingVertical: spacing[14], paddingHorizontal: spacing[10] }]}
      accessible
      accessibilityLabel={`${label} : ${value}`}>
      <AppText
        variant="statValue"
        align="center"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.75}
        style={styles.statValue}
        accessible={false}>
        {value}
      </AppText>
      <AppText
        variant="eyebrow"
        color="text3"
        align="center"
        style={styles.statLabel}
        accessible={false}>
        {label}
      </AppText>
    </Surface>
  );
}

/** Récapitulatif de fin de séance (`.completion`) : badge, statistiques et suite. */
export function CompletionView({ log, programs = [], onDone }: CompletionViewProps) {
  const { theme, accessibility } = useTheme();
  const { colors, spacing } = theme;
  const insets = useSafeAreaInsets();
  const reduceMotion = accessibility.reduceMotion;
  const sessionTitle = logSessionTitle(log);
  const next = suggestNextSession(log, programs);
  const when = formatFinishedWhen(log.finishedAt);
  const summary =
    log.programId === PRESET_PROGRAM_ID
      ? `${sessionTitle} terminée · ${when}`
      : `${sessionTitle} terminée · ${log.programName} · ${when}`;

  const badgeScale = useSharedValue(reduceMotion ? 1 : 0.55);

  useEffect(() => {
    if (reduceMotion) {
      badgeScale.value = 1;
      return;
    }
    badgeScale.value = withSpring(1, { damping: 14, stiffness: 180, mass: 0.8 });
  }, [reduceMotion, badgeScale]);

  const badgeStyle = useAnimatedStyle(() => ({
    transform: [{ scale: badgeScale.value }],
  }));

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={[
        styles.content,
        {
          paddingHorizontal: spacing[22],
          paddingTop: spacing[34] + insets.top,
          paddingBottom: spacing[26] + insets.bottom,
          gap: spacing[0],
        },
      ]}
      showsVerticalScrollIndicator={false}
      testID="completion-view">
      <View style={styles.spacer} />
      <Animated.View style={badgeStyle}>
        <ProgressRing
          progress={1}
          size={140}
          strokeWidth={8}
          color={colors.accent}
          trackColor={colors.surface2}
          accessibilityLabel="Séance terminée"
        />
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.badgeCenter]}>
          <Ionicons name="checkmark" size={52} color={colors.accent} accessible={false} />
        </View>
      </Animated.View>

      <AppText variant="eyebrow" color="accentInk" style={{ marginTop: spacing[24] }}>
        Séance enregistrée
      </AppText>
      <AppText
        variant="title"
        align="center"
        accessibilityRole="header"
        accessibilityLiveRegion="polite"
        testID="completion-heading"
        style={{
          marginTop: spacing[8],
          fontSize: 36,
          lineHeight: 39,
          fontWeight: '800',
          letterSpacing: -1.2,
        }}>
        Bien joué.
      </AppText>
      <AppText
        variant="callout"
        color="text3"
        align="center"
        testID="completion-subtitle"
        style={{ marginTop: spacing[8], fontWeight: '500' }}>
        {summary}
      </AppText>

      <View style={[styles.stats, { marginTop: spacing[24], gap: spacing[10] }]}>
        <StatTile value={fmtDuration(log.durationSec)} label="Durée" />
        <StatTile value={`${log.setsDone}/${log.setsTotal}`} label="Séries" />
        <StatTile value={`${log.exercisesDone}/${log.exercisesTotal}`} label="Exercices" />
      </View>

      <Button
        variant="primary"
        block
        label="Retour au programme"
        onPress={onDone}
        testID="completion-done-button"
        style={{ marginTop: spacing[22] }}
        icon={
          <Ionicons name="checkmark" size={18} color={colors.accentContrast} accessible={false} />
        }
      />
      <AppText
        variant="footnote"
        color="text3"
        align="center"
        style={{ marginTop: spacing[14], fontWeight: '500' }}>
        Prochaine étape :{' '}
        <AppText variant="footnote" color="accentInk" style={{ fontWeight: '700' }}>
          {next.label}
        </AppText>
      </AppText>
      <View style={styles.spacer} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    alignItems: 'center',
  },
  spacer: {
    flexGrow: 1,
    flexShrink: 1,
    minHeight: 0,
  },
  badgeCenter: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  stats: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    width: '100%',
  },
  stat: {
    flexGrow: 1,
    flexBasis: 96,
  },
  statValue: {
    fontSize: 36,
    lineHeight: 40,
    fontWeight: '800',
    letterSpacing: -1.2,
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    marginTop: 5,
    fontSize: 10,
    letterSpacing: 0.75,
  },
});
