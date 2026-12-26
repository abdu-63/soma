import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { useTheme } from '@/theme';

export interface SwitchProps {
  value: boolean;
  onValueChange: (value: boolean) => void;
  accessibilityLabel: string;
  disabled?: boolean;
  testID?: string;
}

const TRACK_WIDTH = 52;
const TRACK_HEIGHT = 32;
const THUMB_SIZE = 28;
const THUMB_TRAVEL = TRACK_WIDTH - THUMB_SIZE - 4;

/** Interrupteur (`.switch`) : piste colorée, pouce animé par ressort, cible 44 pt. */
export function Switch({
  value,
  onValueChange,
  accessibilityLabel,
  disabled = false,
  testID,
}: SwitchProps) {
  const { theme, accessibility } = useTheme();
  const { colors, motion } = theme;
  const position = useSharedValue(value ? 1 : 0);

  useEffect(() => {
    const target = value ? 1 : 0;
    if (accessibility.reduceMotion) {
      position.value = target;
      return;
    }
    position.value = withSpring(target, motion.springs.tabIndicator);
  }, [value, accessibility.reduceMotion, motion.springs.tabIndicator, position]);

  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: position.value * THUMB_TRAVEL }],
  }));

  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => onValueChange(!value)}
      testID={testID}
      style={styles.hitArea}>
      <View
        style={[
          styles.track,
          { backgroundColor: value ? colors.switchOn : colors.switchOff },
          disabled && styles.disabled,
        ]}>
        <Animated.View
          style={[
            styles.thumb,
            {
              backgroundColor: value ? colors.bg : colors.text,
              shadowColor: theme.shadows.sm.shadowColor,
            },
            thumbStyle,
          ]}
        />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hitArea: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  track: {
    width: TRACK_WIDTH,
    height: TRACK_HEIGHT,
    borderRadius: 999,
  },
  thumb: {
    position: 'absolute',
    top: 2,
    left: 2,
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: THUMB_SIZE / 2,
    shadowOpacity: 0.22,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  disabled: {
    opacity: 0.45,
  },
});
