import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import {
  Animated,
  Image,
  StyleSheet,
  View,
  type ImageResizeMode,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { getExerciseImages } from '@/domain';
import { useTheme } from '@/theme';
import { AppText } from './AppText';

export interface ExerciseImageProps {
  exerciseId: string;
  alt: string;
  resizeMode?: ImageResizeMode;
  style?: StyleProp<ViewStyle>;
  /** Masque le libellé du placeholder quand la carte est très compacte. */
  compactPlaceholder?: boolean;
}

const ALTERNATION_MS = 900;
const FADE_MS = 320;

/**
 * Illustration d'exercice : alternance en fondu entre les poses `start` et
 * `peak` quand les deux existent, image fixe sinon, placeholder vide si
 * l'exercice n'a pas d'illustration. Le mouvement est désactivé en mouvement réduit.
 */
export function ExerciseImage({
  exerciseId,
  alt,
  resizeMode = 'contain',
  style,
  compactPlaceholder = false,
}: ExerciseImageProps) {
  const { theme, accessibility } = useTheme();
  const { colors } = theme;
  const images = getExerciseImages(exerciseId);
  const [peakOpacity] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!images?.peak || accessibility.reduceMotion) {
      peakOpacity.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(peakOpacity, {
          toValue: 1,
          duration: FADE_MS,
          delay: ALTERNATION_MS,
          useNativeDriver: true,
        }),
        Animated.timing(peakOpacity, {
          toValue: 0,
          duration: FADE_MS,
          delay: ALTERNATION_MS,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => {
      loop.stop();
    };
  }, [images?.peak, accessibility.reduceMotion, peakOpacity]);

  const decorative = compactPlaceholder;

  if (!images) {
    return (
      <View
        style={[styles.root, styles.placeholder, style]}
        accessible={!decorative}
        accessibilityRole={decorative ? undefined : 'image'}
        accessibilityLabel={decorative ? undefined : `${alt}. Pas d’illustration disponible.`}>
        <Ionicons name="barbell-outline" size={compactPlaceholder ? 32 : 48} color={colors.text3} />
        {compactPlaceholder ? null : (
          <AppText variant="footnote" color="text3" style={styles.placeholderText}>
            Pas d’illustration
          </AppText>
        )}
      </View>
    );
  }

  return (
    <View style={[styles.root, style]}>
      <Image
        source={images.start}
        style={styles.image}
        resizeMode={resizeMode}
        accessible={!decorative}
        accessibilityRole={decorative ? undefined : 'image'}
        accessibilityLabel={decorative ? undefined : alt}
        accessibilityIgnoresInvertColors
      />
      {images.peak !== undefined ? (
        <Animated.Image
          source={images.peak}
          style={[styles.image, styles.peak, { opacity: peakOpacity }]}
          resizeMode={resizeMode}
          accessible={false}
          accessibilityIgnoresInvertColors
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  peak: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  placeholder: {
    gap: 6,
  },
  placeholderText: {
    fontSize: 12,
  },
});
