import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme';
import { AppText } from './AppText';

export interface CreditTextProps {
  prefix: string;
}

const CREDIT_URL = 'https://weighttraining.guide/';
const REPDB_URL = 'https://repdb.co';

function openExternalUrl(url: string): void {
  void Linking.openURL(url).catch(() => {
    // Le lien externe est optionnel : l'application reste utilisable hors ligne.
  });
}

/** Ligne de crédit communautaire : weighttraining.guide (20 illustrations) et RepDB (12 ajouts). */
export function CreditText({ prefix }: CreditTextProps) {
  const { theme } = useTheme();

  return (
    <View style={styles.credit}>
      <View style={styles.lineRow}>
        <AppText variant="footnote" color="text3" align="center" style={styles.line}>
          {prefix}
        </AppText>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="weighttraining.guide"
          accessibilityHint="Ouvre le site weighttraining.guide dans le navigateur"
          hitSlop={8}
          onPress={() => openExternalUrl(CREDIT_URL)}>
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
      <View style={styles.lineRow}>
        <AppText variant="footnote" color="text3" align="center" style={styles.line}>
          Exercices ajoutés : Exercise data by{' '}
        </AppText>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="RepDB (repdb.co)"
          accessibilityHint="Ouvre le site repdb.co dans le navigateur"
          hitSlop={8}
          onPress={() => openExternalUrl(REPDB_URL)}>
          <AppText
            variant="footnote"
            color="text3"
            style={[styles.line, styles.link, { textDecorationColor: theme.colors.lineStrong }]}>
            RepDB (repdb.co)
          </AppText>
        </Pressable>
        <AppText variant="footnote" color="text3" style={styles.line}>
          .
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  credit: {
    marginTop: 26,
    marginHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lineRow: {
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
