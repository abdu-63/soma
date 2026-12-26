import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme';
import { AppText } from './AppText';

export interface CreditTextProps {
  prefix: string;
}

const CREDIT_URL = 'https://weighttraining.guide/';

/** Ligne de crédit communautaire avec lien vers weighttraining.guide. */
export function CreditText({ prefix }: CreditTextProps) {
  const { theme } = useTheme();

  return (
    <View style={styles.credit}>
      <AppText variant="footnote" color="text3" align="center" style={styles.line}>
        {prefix}
      </AppText>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel="weighttraining.guide"
        accessibilityHint="Ouvre le site weighttraining.guide dans le navigateur"
        hitSlop={8}
        onPress={() => {
          void Linking.openURL(CREDIT_URL).catch(() => {
            // Le lien externe est optionnel : l'application reste utilisable hors ligne.
          });
        }}>
        <AppText
          variant="footnote"
          color="text3"
          style={[styles.line, styles.link, { textDecorationColor: theme.colors.lineStrong }]}>
          weighttraining.guide
        </AppText>
      </Pressable>
      <AppText variant="footnote" color="text3" style={styles.line}>
        .
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  credit: {
    marginTop: 26,
    marginHorizontal: 8,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'center',
  },
  line: {
    lineHeight: 19,
  },
  link: {
    textDecorationLine: 'underline',
  },
});
