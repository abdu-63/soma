/* eslint-disable react-hooks/immutability -- Les SharedValue Reanimated sont mutables par conception. */
import type { ReactNode } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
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

import { useTheme } from '@/theme';

export interface BottomSheetProps {
  visible: boolean;
  onClose: () => void;
  accessibilityLabel: string;
  /** Libellé vocal de la poignée de fermeture (défaut générique de feuille). */
  closeLabel?: string;
  testID?: string;
  maxHeightRatio?: number;
  children: ReactNode;
}

const CLOSE_DISTANCE_RATIO = 0.25;
const CLOSE_VELOCITY = 800;

/**
 * Feuille modale basse (`.layer`, `.scrim`, `.sheet`) : scrim, poignée pleine
 * largeur glissable vers le bas avec continuité de vitesse, ressort
 * interruptible et fermeture sans ressort en mouvement réduit.
 */
export function BottomSheet({
  visible,
  onClose,
  accessibilityLabel,
  closeLabel = 'Fermer la feuille',
  testID,
  maxHeightRatio = 0.9,
  children,
}: BottomSheetProps) {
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
  const closingRef = useRef(false);

  const finishUserClose = useCallback(() => {
    closingRef.current = false;
    setRendered(false);
    onClose();
  }, [onClose]);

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
      if (finished) runOnJS(setRendered)(false);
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
  ]);

  const requestClose = useCallback(
    (velocity = 0) => {
      if (closingRef.current) return;
      if (reduceMotion) {
        finishUserClose();
        return;
      }
      closingRef.current = true;
      const height = panelHeight.value > 0 ? panelHeight.value : windowHeight * 0.5;
      scrimOpacity.value = withTiming(0, { duration: baseDuration });
      translateY.value = withSpring(height, { damping, stiffness, mass, velocity }, (finished) => {
        'worklet';
        if (finished) runOnJS(finishUserClose)();
      });
    },
    [
      reduceMotion,
      finishUserClose,
      panelHeight,
      windowHeight,
      scrimOpacity,
      baseDuration,
      translateY,
      damping,
      stiffness,
      mass,
    ]
  );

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
          runOnJS(finishUserClose)();
          return;
        }
        scrimOpacity.value = withTiming(0, { duration: baseDuration });
        translateY.value = withSpring(
          height,
          { damping, stiffness, mass, velocity: event.velocityY },
          (finished) => {
            'worklet';
            if (finished) runOnJS(finishUserClose)();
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

  const maxHeight = Math.min(windowHeight * maxHeightRatio, 840);

  return (
    <Modal
      visible={rendered}
      transparent
      statusBarTranslucent
      animationType="none"
      onRequestClose={() => requestClose()}>
      <View style={styles.root}>
        <Animated.View
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }, scrimStyle]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => requestClose()}
            accessible={false}
            testID={testID ? `${testID}-scrim` : undefined}
          />
        </Animated.View>
        <Animated.View
          onLayout={handlePanelLayout}
          accessibilityViewIsModal
          accessibilityLabel={accessibilityLabel}
          testID={testID}
          style={[
            styles.panel,
            {
              maxHeight,
              backgroundColor: colors.surface,
              borderTopColor: colors.sheetEdge,
              borderTopLeftRadius: radii['6xl'],
              borderTopRightRadius: radii['6xl'],
            },
            theme.shadows.lg,
            panelStyle,
          ]}>
          <GestureDetector gesture={dragGesture}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={closeLabel}
              accessibilityHint="Glisser vers le bas ou toucher pour fermer"
              onPress={() => requestClose()}
              testID={testID ? `${testID}-grip` : undefined}
              style={styles.gripArea}>
              <View style={[styles.grip, { backgroundColor: colors.lineStrong }]} />
            </Pressable>
          </GestureDetector>
          <ScrollView
            style={styles.scroll}
            showsVerticalScrollIndicator={false}
            bounces={false}
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets
            contentContainerStyle={{
              paddingHorizontal: spacing[20],
              paddingBottom: spacing[24] + insets.bottom,
            }}>
            {children}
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
    maxWidth: 540,
    borderTopWidth: 1,
  },
  scroll: {
    flexShrink: 1,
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
    borderRadius: 999,
  },
});
