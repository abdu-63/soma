import type { ComponentRef, ReactNode, Ref } from 'react';
import { ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';

export interface ScreenProps {
  children: ReactNode;
  scroll?: boolean;
  /** Style du conteneur interne (largeur max + alignement du contenu). */
  contentStyle?: StyleProp<ViewStyle>;
  /** @deprecated Utiliser `contentStyle`. Conservé pour compatibilité. */
  contentContainerStyle?: StyleProp<ViewStyle>;
  /** Référence au ScrollView interne pour faire défiler vers un champ. */
  scrollRef?: Ref<ComponentRef<typeof ScrollView>>;
  testID?: string;
}

/**
 * Écran racine : safe areas (haut, gauche, droite, bas pour la barre flottante),
 * fond et couleur de texte cohérents avec le thème résolu.
 */
export function Screen({
  children,
  scroll = true,
  contentStyle,
  contentContainerStyle,
  scrollRef,
  testID,
}: ScreenProps) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { colors, layout } = theme;

  const padding = {
    paddingTop: layout.screenPaddingTop + insets.top,
    paddingBottom: layout.screenPaddingBottom + insets.bottom,
    paddingLeft: Math.max(layout.screenPaddingX, insets.left),
    paddingRight: Math.max(layout.screenPaddingX, insets.right),
  };
  const inner = (
    <View
      style={[
        styles.inner,
        { maxWidth: layout.screenMaxWidth },
        contentStyle,
        contentContainerStyle,
      ]}>
      {children}
    </View>
  );

  if (!scroll) {
    return (
      <View testID={testID} style={[styles.root, { backgroundColor: colors.bg }, padding]}>
        {inner}
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <ScrollView
        ref={scrollRef}
        testID={testID}
        style={[styles.root, { backgroundColor: colors.bg }]}
        contentContainerStyle={padding}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        alwaysBounceVertical={false}>
        {inner}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  inner: {
    width: '100%',
    alignSelf: 'center',
  },
});
