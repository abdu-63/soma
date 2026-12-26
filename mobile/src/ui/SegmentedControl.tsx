/* eslint-disable react-hooks/immutability -- Les SharedValue Reanimated sont mutables par conception. */
import { useEffect, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { useTheme } from '@/theme';
import { AppText } from './AppText';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  sublabel?: string;
  testID?: string;
}

export interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Verrouille le contrôle (geste et appuis neutralisés, style atténué). */
  disabled?: boolean;
  accessibilityLabel?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

const PADDING = 4;
const GAP = 4;
const EDGE_DIMENSION = 70;
const EDGE_CONSTANT = 0.55;
const DECELERATION_RATE = 0.997;

function rubberband(overshoot: number, dimension: number, constant: number): number {
  'worklet';
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

/**
 * Contrôle segmenté glissable (`.segmented`) : le pill suit le doigt avec
 * bande élastique aux extrémités puis un ressort interruptible choisit l'option.
 * En mouvement réduit, aucun ressort : la position est posée directement.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  disabled = false,
  accessibilityLabel,
  testID,
  style,
}: SegmentedControlProps<T>) {
  const { theme, accessibility } = useTheme();
  const { colors, radii, touchTargets } = theme;
  const { damping, stiffness, mass } = theme.motion.springs.segment;
  const reduceMotion = accessibility.reduceMotion;

  const count = Math.max(options.length, 1);
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value)
  );

  const [trackWidth, setTrackWidth] = useState(0);
  const [highlight, setHighlight] = useState<number | null>(null);

  const segmentWidth = trackWidth > 0 ? (trackWidth - GAP * (count - 1)) / count : 0;
  const step = segmentWidth + GAP;
  const maxX = step * (count - 1);

  const pillX = useSharedValue(0);
  const startPill = useSharedValue(0);
  const minXSv = useSharedValue(0);
  const maxXSv = useSharedValue(0);
  const stepSv = useSharedValue(0);
  const selectedIndexSv = useSharedValue(selectedIndex);
  const highlightSv = useSharedValue(-1);
  const previousWidth = useRef(0);
  const pendingVelocity = useRef(0);

  useEffect(() => {
    selectedIndexSv.value = selectedIndex;
  }, [selectedIndex, selectedIndexSv]);

  useEffect(() => {
    stepSv.value = step;
    maxXSv.value = maxX;
  }, [step, maxX, stepSv, maxXSv]);

  useEffect(() => {
    if (segmentWidth <= 0) return;
    const target = selectedIndex * step;
    const widthChanged = previousWidth.current !== trackWidth;
    previousWidth.current = trackWidth;

    if (widthChanged || reduceMotion) {
      pillX.value = target;
      pendingVelocity.current = 0;
      return;
    }

    if (Math.abs(pillX.value - target) < 0.01) {
      pendingVelocity.current = 0;
      return;
    }

    const velocity = pendingVelocity.current * 0.55;
    pendingVelocity.current = 0;
    pillX.value = withSpring(target, { damping, stiffness, mass, velocity });
  }, [
    selectedIndex,
    step,
    segmentWidth,
    trackWidth,
    reduceMotion,
    damping,
    stiffness,
    mass,
    pillX,
  ]);

  const restorePill = () => {
    'worklet';
    const target = selectedIndexSv.value * stepSv.value;
    if (reduceMotion) {
      pillX.value = target;
      return;
    }
    pillX.value = withSpring(target, { damping, stiffness, mass, velocity: 0 });
  };

  const commitIndex = (index: number, velocity: number) => {
    const option = options[index];
    if (!option) return;
    if (disabled) return;
    if (option.value === value) {
      pendingVelocity.current = 0;
      return;
    }
    pendingVelocity.current = velocity;
    onChange(option.value);
  };

  const panGesture = usePanGesture({
    enabled: !disabled,
    activeOffsetX: [-8, 8],
    failOffsetY: [-12, 12],
    onBegin: () => {
      'worklet';
      startPill.value = pillX.value;
      highlightSv.value = -1;
    },
    onUpdate: (event) => {
      'worklet';
      const min = minXSv.value;
      const max = maxXSv.value;
      const currentStep = stepSv.value;
      if (currentStep <= 0) return;
      const raw = startPill.value + event.translationX;
      let x = raw;
      if (x < min) x = min - rubberband(min - x, EDGE_DIMENSION, EDGE_CONSTANT);
      else if (x > max) x = max + rubberband(x - max, EDGE_DIMENSION, EDGE_CONSTANT);
      pillX.value = x;
      const clamped = Math.min(max, Math.max(min, x));
      const index = Math.min(count - 1, Math.max(0, Math.round(clamped / currentStep)));
      if (index !== highlightSv.value) {
        highlightSv.value = index;
        runOnJS(setHighlight)(index);
      }
    },
    onDeactivate: (event) => {
      'worklet';
      const min = minXSv.value;
      const max = maxXSv.value;
      const currentStep = stepSv.value;
      if (currentStep <= 0) {
        highlightSv.value = -1;
        runOnJS(setHighlight)(-1);
        return;
      }
      const base = Math.min(max, Math.max(min, pillX.value));
      const projection =
        (((event.velocityX / 1000) * DECELERATION_RATE) / (1 - DECELERATION_RATE)) * 0.65;
      const projectedX = base + projection;
      const index = Math.min(count - 1, Math.max(0, Math.round(projectedX / currentStep)));
      highlightSv.value = -1;
      runOnJS(setHighlight)(-1);
      if (index !== selectedIndexSv.value) {
        runOnJS(commitIndex)(index, event.velocityX);
      } else {
        restorePill();
      }
    },
    onFinalize: (event) => {
      'worklet';
      if (event.canceled) {
        highlightSv.value = -1;
        runOnJS(setHighlight)(-1);
        restorePill();
      }
    },
  });

  const pillAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pillX.value }],
  }));

  const handleLayout = (event: LayoutChangeEvent) => {
    setTrackWidth(Math.max(event.nativeEvent.layout.width, 0));
  };

  const visualSelected = highlight ?? selectedIndex;

  return (
    <View
      testID={testID}
      style={[
        styles.outer,
        {
          padding: PADDING,
          borderRadius: radii.pill,
          backgroundColor: colors.segBg,
        },
        style,
        disabled && styles.disabled,
      ]}>
      <GestureDetector gesture={panGesture}>
        <View style={styles.track} onLayout={handleLayout}>
          {segmentWidth > 0 ? (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.pill,
                {
                  width: segmentWidth,
                  borderRadius: radii.pill,
                  backgroundColor: colors.segPill,
                },
                theme.shadows.sm,
                pillAnimatedStyle,
              ]}
            />
          ) : null}
          <View
            accessibilityRole="tablist"
            accessibilityLabel={accessibilityLabel}
            style={[styles.tabs, { gap: GAP }]}>
            {options.map((option, index) => {
              const selected = index === visualSelected;
              return (
                <Pressable
                  key={option.value}
                  accessibilityRole="tab"
                  accessibilityLabel={
                    option.sublabel ? `${option.label}, ${option.sublabel}` : option.label
                  }
                  accessibilityState={{ selected, disabled }}
                  disabled={disabled}
                  onPress={() => commitIndex(index, 0)}
                  testID={option.testID}
                  style={[
                    styles.tab,
                    {
                      minHeight: touchTargets.min,
                      borderRadius: radii.pill,
                    },
                  ]}>
                  <AppText
                    variant="bodyStrong"
                    color={selected ? 'accentContrast' : 'text2'}
                    style={styles.title}
                    numberOfLines={1}
                    accessible={false}>
                    {option.label}
                  </AppText>
                  {option.sublabel ? (
                    <AppText
                      variant="footnote"
                      color={selected ? 'accentContrast' : 'text3'}
                      style={styles.sublabel}
                      numberOfLines={1}
                      accessible={false}>
                      {option.sublabel}
                    </AppText>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    width: '100%',
  },
  disabled: {
    opacity: 0.7,
  },
  track: {
    position: 'relative',
    height: 52,
  },
  pill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
  },
  tabs: {
    flex: 1,
    flexDirection: 'row',
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  title: {
    fontWeight: '700',
  },
  sublabel: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
  },
});
