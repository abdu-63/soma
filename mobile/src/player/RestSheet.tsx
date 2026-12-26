/* eslint-disable react-hooks/immutability -- Les SharedValue Reanimated sont mutables par conception. */
import { useCallback, useEffect, useState } from 'react';
import {
  AppState,
  Modal,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
} from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { clamp, fmtClock } from '@/domain';
import { useTheme } from '@/theme';
import { AppText, Button, ProgressRing } from '@/ui';

import { restHint } from './format';
import { REST_RING_SIZE, REST_RING_STROKE, restRingProgress } from './rings';

export interface RestSheetProps {
  visible: boolean;
  endsAt: number;
  totalMs: number;
  nextLabel: string;
  onSkip: () => void;
  onAdjust: (deltaSec: number) => void;
}

const CLOSE_DISTANCE_RATIO = 0.25;
const CLOSE_VELOCITY = 800;

interface RestSnapshot {
  endsAt: number;
  totalMs: number;
  nextLabel: string;
}

/**
 * Feuille de repos : anneau et compte à rebours, ±15 s, « Passer le repos ».
 * Fermeture par glissement vers le bas (Gesture Handler + Reanimated) sans ressort
 * lorsque les mouvements sont réduits. Le décompte s'affiche localement ; sa
 * résolution est assurée par le surveillant global (`restMonitor`).
 */
export function RestSheet({
  visible,
  endsAt,
  totalMs,
  nextLabel,
  onSkip,
  onAdjust,
}: RestSheetProps) {
  const { theme, accessibility } = useTheme();
  const { colors, radii, spacing } = theme;
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const reduceMotion = accessibility.reduceMotion;
  const { damping, stiffness, mass } = theme.motion.springs.sheet;
  const baseDuration = theme.motion.durations.base;

  const translateY = useSharedValue(reduceMotion ? 0 : 80);
  const startY = useSharedValue(0);
  const panelHeight = useSharedValue(0);
  const scrimOpacity = useSharedValue(reduceMotion ? 1 : 0);
  const [rendered, setRendered] = useState(visible);
  const [snapshot, setSnapshot] = useState<RestSnapshot>({ endsAt, totalMs, nextLabel });
  const [now, setNow] = useState(() => Date.now());

  const shown = visible ? { endsAt, totalMs, nextLabel } : snapshot;

  const finishDismiss = useCallback(() => {
    setRendered(false);
  }, []);

  const finishSkipClose = useCallback(() => {
    setRendered(false);
    onSkip();
  }, [onSkip]);

  useEffect(() => {
    if (!visible) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronisation ponctuelle avec les props visibles
    setSnapshot({ endsAt, totalMs, nextLabel });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- rafraîchit l'horloge dès l'ouverture et après ±15 s
    setNow(Date.now());
  }, [visible, endsAt, totalMs, nextLabel]);

  useEffect(() => {
    if (!visible) return;
    const tick = () => setNow(Date.now());
    const interval = setInterval(tick, 200);
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') tick();
    });
    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- monte la feuille avant l'animation d'ouverture
    setRendered(true);
    if (reduceMotion) {
      translateY.value = 0;
      scrimOpacity.value = 1;
      return;
    }
    translateY.value = 80;
    scrimOpacity.value = 0;
    translateY.value = withSpring(0, { damping, stiffness, mass });
    scrimOpacity.value = withTiming(1, { duration: baseDuration });
  }, [visible, reduceMotion, damping, stiffness, mass, baseDuration, translateY, scrimOpacity]);

  useEffect(() => {
    if (visible || !rendered) return;
    const height = panelHeight.value > 0 ? panelHeight.value : windowHeight * 0.5;
    if (reduceMotion) {
      translateY.value = height;
      scrimOpacity.value = 0;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- fermeture immédiate en mouvement réduit
      setRendered(false);
      return;
    }
    scrimOpacity.value = withTiming(0, { duration: baseDuration });
    translateY.value = withTiming(height, { duration: baseDuration }, (finished) => {
      'worklet';
      if (finished) runOnJS(finishDismiss)();
    });
  }, [
    visible,
    rendered,
    reduceMotion,
    baseDuration,
    translateY,
    scrimOpacity,
    panelHeight,
    windowHeight,
    finishDismiss,
  ]);

  const handlePanelLayout = (event: LayoutChangeEvent) => {
    panelHeight.value = Math.max(event.nativeEvent.layout.height, 0);
  };

  const dragGesture = usePanGesture({
    activeOffsetY: [-10000, 8],
    failOffsetX: [-24, 24],
    onBegin: () => {
      'worklet';
      startY.value = translateY.value;
    },
    onUpdate: (event) => {
      'worklet';
      const next = Math.max(0, startY.value + event.translationY);
      translateY.value = next;
      const height = panelHeight.value;
      if (height > 0) {
        scrimOpacity.value = Math.max(0, Math.min(1, 1 - next / height));
      }
    },
    onDeactivate: (event) => {
      'worklet';
      const height = panelHeight.value > 0 ? panelHeight.value : windowHeight * 0.5;
      const shouldClose =
        translateY.value > height * CLOSE_DISTANCE_RATIO || event.velocityY > CLOSE_VELOCITY;
      if (shouldClose) {
        if (reduceMotion) {
          runOnJS(finishSkipClose)();
          return;
        }
        scrimOpacity.value = withTiming(0, { duration: baseDuration });
        translateY.value = withSpring(
          height,
          { damping, stiffness, mass, velocity: event.velocityY },
          (finished) => {
            'worklet';
            if (finished) runOnJS(finishSkipClose)();
          }
        );
        return;
      }
      if (reduceMotion) {
        translateY.value = 0;
        scrimOpacity.value = 1;
        return;
      }
      translateY.value = withSpring(0, { damping, stiffness, mass });
      scrimOpacity.value = withTiming(1, { duration: baseDuration });
    },
    onFinalize: (event) => {
      'worklet';
      if (!event.canceled) return;
      if (reduceMotion) {
        translateY.value = 0;
        scrimOpacity.value = 1;
        return;
      }
      translateY.value = withSpring(0, { damping, stiffness, mass });
      scrimOpacity.value = withTiming(1, { duration: baseDuration });
    },
  });

  const panelStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  const scrimStyle = useAnimatedStyle(() => ({
    opacity: scrimOpacity.value,
  }));

  const remaining = clamp(shown.endsAt - now, 0, shown.totalMs);
  const clock = fmtClock(remaining);
  const hint = restHint(remaining);
  const ringProgress = restRingProgress(remaining, shown.totalMs);
  const maxHeight = Math.min(windowHeight * 0.9, 760);

  return (
    <Modal
      visible={rendered}
      transparent
      statusBarTranslucent
      animationType="none"
      onRequestClose={onSkip}>
      <View style={styles.root}>
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }, scrimStyle]}
        />
        <Animated.View
          onLayout={handlePanelLayout}
          accessibilityViewIsModal
          accessibilityLabel="Repos"
          testID="rest-sheet"
          style={[
            styles.panel,
            {
              maxHeight,
              backgroundColor: colors.surface,
              borderTopColor: colors.sheetEdge,
              borderTopLeftRadius: radii['5xl'],
              borderTopRightRadius: radii['5xl'],
            },
            theme.shadows.lg,
            panelStyle,
          ]}>
          <GestureDetector gesture={dragGesture}>
            <View
              accessible={false}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              testID="rest-sheet-grip"
              style={styles.gripArea}>
              <View
                style={[
                  styles.grip,
                  { backgroundColor: colors.lineStrong, borderRadius: radii.pill },
                ]}
              />
            </View>
          </GestureDetector>

          <ScrollView
            bounces={false}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[
              styles.body,
              {
                paddingHorizontal: spacing[22],
                paddingBottom: spacing[22] + insets.bottom,
              },
            ]}>
            <AppText variant="eyebrow" color="text3">
              Repos
            </AppText>
            <AppText
              variant="callout"
              color="text2"
              align="center"
              style={{ marginTop: spacing[6], fontWeight: '500' }}
              testID="rest-next">
              {shown.nextLabel}
            </AppText>

            <View style={[styles.clockWrap, { marginTop: spacing[8] }]}>
              <ProgressRing
                progress={ringProgress}
                size={REST_RING_SIZE}
                strokeWidth={REST_RING_STROKE}
                color={colors.accent}
                trackColor={colors.surface2}
                hideChildren={false}
              />
              <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.clockCenter]}>
                <AppText
                  variant="pageTitle"
                  color="text"
                  align="center"
                  accessibilityRole="timer"
                  accessibilityLabel={`Temps de repos restant : ${clock}`}
                  testID="rest-time"
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.6}
                  maxFontSizeMultiplier={1.4}
                  style={styles.time}>
                  {clock}
                </AppText>
                <AppText
                  variant="footnote"
                  color="text3"
                  align="center"
                  accessibilityLiveRegion="polite"
                  testID="rest-hint"
                  style={{ marginTop: spacing[10] }}>
                  {hint}
                </AppText>
              </View>
            </View>

            <View
              style={[
                styles.actions,
                { gap: spacing[10], marginTop: spacing[12], marginBottom: spacing[4] },
              ]}>
              <Button
                variant="soft"
                label="−15 s"
                accessibilityLabel="Retirer 15 secondes"
                onPress={() => {
                  setNow(Date.now());
                  onAdjust(-15);
                }}
                testID="rest-minus"
                style={styles.adjustButton}
              />
              <Button
                variant="soft"
                label="Passer le repos"
                onPress={onSkip}
                testID="rest-skip"
                style={styles.skipButton}
              />
              <Button
                variant="soft"
                label="+15 s"
                accessibilityLabel="Ajouter 15 secondes"
                onPress={() => {
                  setNow(Date.now());
                  onAdjust(15);
                }}
                testID="rest-plus"
                style={styles.adjustButton}
              />
            </View>
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  panel: {
    width: '100%',
    maxWidth: 440,
    borderTopWidth: 1,
  },
  gripArea: {
    width: '100%',
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 4,
    paddingBottom: 6,
  },
  grip: {
    width: 40,
    height: 5,
  },
  body: {
    alignItems: 'center',
  },
  clockWrap: {
    width: REST_RING_SIZE,
    height: REST_RING_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clockCenter: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  time: {
    fontSize: 60,
    lineHeight: 62,
    fontWeight: '800',
    letterSpacing: -2.5,
    fontVariant: ['tabular-nums'],
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  adjustButton: {
    flex: 1,
    minHeight: 54,
    paddingHorizontal: 8,
  },
  skipButton: {
    flex: 2.2,
    minHeight: 54,
    paddingHorizontal: 8,
  },
});
