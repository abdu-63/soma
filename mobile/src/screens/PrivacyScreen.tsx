import { Ionicons } from '@expo/vector-icons';
import { useState, type ReactNode } from 'react';
import { AccessibilityInfo, Linking, StyleSheet, View } from 'react-native';

import {
  LEGAL_COPY,
  LEGAL_PAGE_PATHS,
  MINIMUM_CONSENT_AGE,
  PRIVACY_POLICY_LABEL,
  SUBPROCESSORS,
  getMentionsLegalesUrl,
  getPrivacyPolicyUrl,
} from '@/legal';
import { useTheme } from '@/theme';
import { AppText, BottomSheet, Button, IconButton, Screen, ScreenHeader, Surface } from '@/ui';

export interface PrivacyPolicyContentProps {
  /** Ouvre les mentions légales intégrées ou publiées si fourni. */
  onOpenMentions?: () => void;
}

export interface PrivacyScreenProps {
  onBack?: () => void;
}

function announce(message: string): void {
  try {
    if (typeof AccessibilityInfo.announceForAccessibility === 'function') {
      AccessibilityInfo.announceForAccessibility(message);
    }
  } catch {
    // Annonce vocale indisponible dans cet environnement.
  }
}

async function openExternal(url: string): Promise<void> {
  try {
    await Linking.openURL(url);
  } catch {
    announce('Impossible d’ouvrir le lien dans le navigateur.');
  }
}

function PolicySection({
  title,
  children,
  testID,
}: {
  title: string;
  children: ReactNode;
  testID?: string;
}) {
  const { theme } = useTheme();
  const { spacing } = theme;
  return (
    <View testID={testID} style={{ marginTop: spacing[18] }}>
      <AppText
        variant="bodyStrong"
        accessibilityRole="header"
        style={{ fontSize: 16, fontWeight: '700' }}>
        {title}
      </AppText>
      <View style={{ marginTop: spacing[8], gap: spacing[8] }}>{children}</View>
    </View>
  );
}

function PolicyParagraph({ children, testID }: { children: ReactNode; testID?: string }) {
  return (
    <AppText
      testID={testID}
      variant="callout"
      color="text2"
      style={{ fontSize: 14, lineHeight: 21 }}>
      {children}
    </AppText>
  );
}

function PolicyBullet({ children }: { children: ReactNode }) {
  const { theme } = useTheme();
  return (
    <View style={styles.bulletRow}>
      <Ionicons
        name="ellipse"
        size={7}
        color={theme.colors.text3}
        style={{ marginTop: 7 }}
        accessible={false}
      />
      <AppText variant="callout" color="text2" style={{ flex: 1, fontSize: 14, lineHeight: 21 }}>
        {children}
      </AppText>
    </View>
  );
}

/**
 * Mentions légales intégrées (miroir de `mentions-legales.html`), affichées dans
 * l'app quand `EXPO_PUBLIC_SITE_URL` n'est pas configuré ou depuis la politique.
 */
export function MentionsLegalesContent() {
  const { theme } = useTheme();
  const { spacing } = theme;
  return (
    <View testID="mentions-legales-content" style={{ gap: spacing[12] }}>
      <View>
        <AppText variant="title" accessibilityRole="header">
          Mentions légales
        </AppText>
        <AppText variant="footnote" color="text2" style={{ marginTop: spacing[4] }}>
          Version du 26/12/2026 · application mobile Soma et PWA historique.
        </AppText>
      </View>
      <View testID="mentions-section-editeur">
        <AppText variant="bodyStrong" accessibilityRole="header">
          Éditeur
        </AppText>
        <AppText variant="callout" color="text2" style={{ marginTop: spacing[6], lineHeight: 20 }}>
          Éditeur : [À COMPLÉTER : prénom et nom ou dénomination] · Statut : [À COMPLÉTER :
          particulier / auto-entrepreneur / association] · Adresse : [À COMPLÉTER] · Contact : [À
          COMPLÉTER : adresse e-mail] · Responsable de la publication : [À COMPLÉTER : prénom et
          nom].
        </AppText>
        <AppText variant="footnote" color="text2" style={{ marginTop: spacing[6], lineHeight: 19 }}>
          Soma est une application personnelle de musculation, non publiée sur l’App Store ni sur
          Google Play ; distribution via Expo Go ou dev build sur appareils personnels.
        </AppText>
      </View>
      <View testID="mentions-section-hebergeur">
        <AppText variant="bodyStrong" accessibilityRole="header">
          Hébergement
        </AppText>
        <AppText variant="callout" color="text2" style={{ marginTop: spacing[6], lineHeight: 20 }}>
          Pages web statiques (PWA, politique de confidentialité, mentions légales) : Vercel Inc.,
          440 N Barranca Ave #4133, Covina, CA 91723, États-Unis. Comptes et synchronisation
          optionnels : Supabase, région de l’Union européenne (projet Soma dédié).
        </AppText>
      </View>
      <View testID="mentions-section-propriete">
        <AppText variant="bodyStrong" accessibilityRole="header">
          Propriété intellectuelle et illustrations
        </AppText>
        <AppText variant="callout" color="text2" style={{ marginTop: spacing[6], lineHeight: 20 }}>
          Code, textes et éléments originaux : propriété de leur auteur. Les 20 illustrations
          historiques sont adaptées de weighttraining.guide pour un usage strictement personnel ;
          toute diffusion publique imposerait de les remplacer. Les 12 illustrations ajoutées au
          catalogue mobile proviennent de RepDB Free Tier avec attribution visible « Exercise data
          by RepDB (repdb.co) » ; le dataset source n’est ni versionné ni redistribué.
        </AppText>
      </View>
      <View testID="mentions-section-sante">
        <AppText variant="bodyStrong" accessibilityRole="header">
          Responsabilité et santé
        </AppText>
        <AppText variant="callout" color="text2" style={{ marginTop: spacing[6], lineHeight: 20 }}>
          Soma propose des programmes à titre informatif et ne remplace pas un avis médical :
          consulte un professionnel de santé en cas de douleur ou de pathologie. Le coach IA est un
          assistant automatisé : tu dialogues avec une IA, ses réponses sont informatives et Soma
          n’est pas un dispositif médical. Il est recommandé d’exporter régulièrement tes données
          depuis Compte → Confidentialité.
        </AppText>
      </View>
    </View>
  );
}

/**
 * Contenu essentiel de la politique de confidentialité Soma (P1.5), affiché
 * dans l'app quand `EXPO_PUBLIC_SITE_URL` n'est pas configuré et sur la route
 * `/privacy`. La version publiée reste `privacy.html` à la racine du dépôt.
 */
export function PrivacyPolicyContent({ onOpenMentions }: PrivacyPolicyContentProps = {}) {
  const { theme } = useTheme();
  const { colors, radii, spacing } = theme;
  const publishedUrl = getPrivacyPolicyUrl();
  const mentionsUrl = getMentionsLegalesUrl();

  return (
    <View testID="privacy-policy-content">
      <Surface padding={18} radius="3xl">
        <AppText variant="eyebrow" color="text3">
          Politique de confidentialité
        </AppText>
        <AppText
          variant="bodyStrong"
          testID="privacy-policy-version"
          style={{ marginTop: spacing[4], fontSize: 16, fontWeight: '700' }}>
          Version {PRIVACY_POLICY_LABEL}
        </AppText>
        <AppText variant="footnote" color="text2" style={{ marginTop: spacing[6], lineHeight: 19 }}>
          Soma est une application personnelle de musculation, non publiée sur l’App Store ni sur
          Google Play. Responsable de traitement : [À COMPLÉTER : nom de l’éditeur] · Contact : [À
          COMPLÉTER : adresse e-mail de contact].
        </AppText>
        {publishedUrl ? (
          <Button
            label="Ouvrir la politique publiée"
            variant="soft"
            onPress={() => {
              void openExternal(publishedUrl);
            }}
            block
            style={{ marginTop: spacing[12] }}
            testID="privacy-open-published-button"
          />
        ) : null}
      </Surface>

      <PolicySection title="1. Données traitées sur ton appareil" testID="privacy-section-local">
        <PolicyParagraph>
          Sans compte, tout reste local dans le stockage de l’appareil (AsyncStorage) : séances
          terminées, programme en cours, programmes personnalisés, réglages (thème, son), sélection
          d’interface et illustrations embarquées. Aucune donnée de séance n’est envoyée sans compte
          ni consentement.
        </PolicyParagraph>
      </PolicySection>

      <PolicySection
        title="2. Données traitées dans ton compte (si tu te connectes)"
        testID="privacy-section-cloud">
        <PolicyBullet>{LEGAL_COPY.otpPurpose}</PolicyBullet>
        <PolicyBullet>
          Réglages synchronisés (thème, son) et programmes personnalisés (séances et exercices).
        </PolicyBullet>
        <PolicyBullet>{LEGAL_COPY.historyData}</PolicyBullet>
        <PolicyBullet>
          Preuve de consentement (type, version de la politique, date d’accord ou de retrait, URL du
          document).
        </PolicyBullet>
        <PolicyBullet>
          Journaux techniques Supabase (connexions, erreurs) conservés selon la politique de
          Supabase.
        </PolicyBullet>
      </PolicySection>

      <PolicySection title="3. Finalités et bases légales" testID="privacy-section-basis">
        <PolicyBullet>{`${LEGAL_COPY.otpPurpose} ${LEGAL_COPY.consentPurpose}`}</PolicyBullet>
        <PolicyBullet>
          Consentement explicite pour la synchronisation des données de séance, recueilli dans
          l’écran Compte avant toute synchronisation et retirable à tout moment.
        </PolicyBullet>
        <PolicyBullet>Refus du consentement : {LEGAL_COPY.refusalDeletesAccount}</PolicyBullet>
        <PolicyBullet>
          Intérêt légitime : sécurité, prévention des abus et limitation des envois de codes.
        </PolicyBullet>
        <PolicyBullet>
          Aucun profilage publicitaire, aucune vente de données, aucun traceur analytique.
        </PolicyBullet>
      </PolicySection>

      <PolicySection
        title={`4. Âge de consentement : ${MINIMUM_CONSENT_AGE} ans`}
        testID="privacy-section-age">
        <PolicyParagraph>
          En France, le consentement au traitement de données personnelles est valable à partir de{' '}
          {MINIMUM_CONSENT_AGE} ans (article 8 du RGPD et article 45 de la loi Informatique et
          Libertés). En dessous de cet âge, l’accord d’un titulaire de l’autorité parentale est
          requis : n’utilise pas le compte sans cet accord.
        </PolicyParagraph>
      </PolicySection>

      <PolicySection title="5. Durées de conservation" testID="privacy-section-retention">
        <PolicyBullet>
          {`Local (appareil) : jusqu’à ce que tu désinstalles l’app ou que tu effaces tes données dans Progrès → Réglages. ${LEGAL_COPY.localClear}`}
        </PolicyBullet>
        <PolicyBullet>
          Tables du compte : profils, réglages, programmes, séances, exercices et historique
          (`profiles`, `user_settings`, `programs`, `program_sessions`, `program_exercises`,
          `workout_logs`) sont conservés tant que ton compte existe, puis supprimés avec lui.
        </PolicyBullet>
        <PolicyBullet>{LEGAL_COPY.tombstonesRetention}</PolicyBullet>
        <PolicyBullet>
          Consentements (`consents`) : conservés tant que le compte existe (accord et retrait
          horodatés), puis supprimés avec le compte.
        </PolicyBullet>
        <PolicyBullet>{LEGAL_COPY.aiRetention}</PolicyBullet>
        <PolicyBullet>
          Journaux techniques Supabase : selon leur politique de rétention ; aucune copie dans
          l’app.
        </PolicyBullet>
        <PolicyBullet>
          Export JSON : créé uniquement à ta demande, fichier temporaire supprimé après partage,
          jamais conservé sur nos serveurs.
        </PolicyBullet>
      </PolicySection>

      <PolicySection
        title="6. Sous-traitants et hébergement"
        testID="privacy-section-subprocessors">
        {SUBPROCESSORS.map((item) => (
          <View key={item.name} style={styles.subprocessorRow}>
            <AppText variant="callout" style={{ fontSize: 14, fontWeight: '700' }}>
              {item.name}
              {item.status === 'planned' ? ' (à venir)' : ''}
            </AppText>
            <AppText variant="footnote" color="text2" style={{ marginTop: 2, lineHeight: 18 }}>
              {item.purpose} · {item.location}
            </AppText>
          </View>
        ))}
        <PolicyParagraph>
          Soma n’est pas publiée sur l’App Store ni sur Google Play ; Apple/App Store n’intervient
          donc pas dans la distribution. Le code et les pages sont hébergés ou vérifiés via GitHub
          et Vercel.
        </PolicyParagraph>
      </PolicySection>

      <PolicySection title="7. Transferts hors Union européenne" testID="privacy-section-transfers">
        <PolicyParagraph>
          Le projet Supabase Soma est hébergé dans une région de l’Union européenne. Certains
          prestataires (Vercel, Expo/EAS, GitHub et, lorsque tu utilises le coach IA, Groq et NVIDIA
          NIM) peuvent traiter des données aux États-Unis : ces transferts sont encadrés par les
          clauses contractuelles types de la Commission européenne ou un cadre équivalent (Data
          Privacy Framework le cas échéant). Tu peux demander une copie des garanties auprès du
          contact ci-dessus.
        </PolicyParagraph>
      </PolicySection>

      <PolicySection
        title="8. Tes droits RGPD et comment les exercer"
        testID="privacy-section-rights">
        <PolicyBullet>
          Accès et portabilité : bouton « Exporter mes données » dans Compte → Confidentialité (JSON
          complet local, preuve locale de consentement et, si connecté avec consentement, données du
          compte dont les conversations et messages du coach IA `ai_conversations` et
          `ai_messages`).
        </PolicyBullet>
        <PolicyBullet>
          Effacement : Compte → Zone de danger → « Supprimer mon compte » efface les données serveur
          (y compris les conversations et messages du coach IA, `ai_conversations`, `ai_messages` et
          `ai_usage`) et locales ; le coach IA permet aussi de supprimer une conversation ou tout
          son historique. Progrès → Réglages → « Effacer mes données » efface uniquement cet
          appareil (historique, programmes personnalisés et séance en cours ; thème, son et preuve
          locale de consentement conservés). Les données du compte ne sont pas supprimées et peuvent
          revenir à la prochaine synchronisation.
        </PolicyBullet>
        <PolicyBullet>
          Retrait du consentement : Compte → Confidentialité → « Retirer mon consentement »
          enregistre le retrait (toutes versions actives), déconnecte le compte et suspend la
          synchronisation jusqu’à un nouvel accord ; un retrait effectué sur un autre appareil est
          détecté avant le prochain cycle de synchronisation.
        </PolicyBullet>
        <PolicyBullet>Refus du consentement : {LEGAL_COPY.refusalDeletesAccount}</PolicyBullet>
        <PolicyBullet>
          Rectification, limitation, opposition : écris au contact indiqué ci-dessus.
        </PolicyBullet>
        <PolicyBullet>
          Réclamation : Commission nationale de l’informatique et des libertés (CNIL),{' '}
          <AppText
            variant="callout"
            color="text"
            accessibilityRole="link"
            onPress={() => {
              void openExternal('https://www.cnil.fr');
            }}
            style={{ fontSize: 14, textDecorationLine: 'underline' }}>
            www.cnil.fr
          </AppText>
          .
        </PolicyBullet>
      </PolicySection>

      <PolicySection title="9. Cookies et traceurs" testID="privacy-section-cookies">
        <PolicyParagraph>
          Aucun cookie publicitaire, aucun outil de mesure d’audience, aucun traceur tiers dans
          l’app mobile. Les pages web statiques (PWA historique et pages légales) ne posent aucun
          traceur ; l’hébergeur Vercel traite les journaux techniques nécessaires à la livraison du
          site.
        </PolicyParagraph>
      </PolicySection>

      <PolicySection title="10. Coach IA (intelligence artificielle)" testID="privacy-section-ai">
        <PolicyBullet>{LEGAL_COPY.aiTransparency}</PolicyBullet>
        <PolicyBullet>{LEGAL_COPY.aiData}</PolicyBullet>
        <PolicyBullet>{LEGAL_COPY.aiProviders}</PolicyBullet>
        <PolicyBullet>{LEGAL_COPY.aiRetention}</PolicyBullet>
        <PolicyBullet>{LEGAL_COPY.aiNotTraining}</PolicyBullet>
        <PolicyBullet>
          Accès au coach IA : compte connecté avec consentement actif uniquement ; sans compte ou
          sans consentement, l’écran invite à se connecter et l’app reste utilisable en local
          (séance, programmes, historique). Les réponses ne sont jamais enregistrées comme séance
          sans validation manuelle dans le créateur.
        </PolicyBullet>
        <PolicyBullet>
          Tables concernées : `ai_conversations` (titre, dates), `ai_messages` (rôle, contenu,
          métadonnées dont l’éventuelle proposition de séance), `ai_usage` et `ai_ip_usage` (quotas
          journaliers, empreinte HMAC-SHA256 d’IP non liée au compte, purgée globalement au-delà de
          30 jours). Les conversations et messages IA sont inclus dans l’export JSON du compte et
          supprimables dans l’écran Coach. Aucune clé fournisseur n’est présente dans l’app ni dans
          le dépôt.
        </PolicyBullet>
      </PolicySection>

      <PolicySection title="11. Mentions légales et contact" testID="privacy-section-contact">
        <PolicyParagraph>
          Éditeur : [À COMPLÉTER : prénom et nom] · Contact données personnelles : [À COMPLÉTER :
          adresse e-mail].
        </PolicyParagraph>
        {mentionsUrl ? (
          <Button
            label="Lire les mentions légales publiées"
            variant="soft"
            onPress={() => {
              void openExternal(mentionsUrl);
            }}
            block
            testID="privacy-mentions-button"
          />
        ) : null}
        {onOpenMentions ? (
          <Button
            label="Mentions légales"
            variant="quiet"
            onPress={onOpenMentions}
            block
            testID="privacy-mentions-in-app-button"
          />
        ) : null}
      </PolicySection>

      <View
        style={[
          styles.note,
          {
            marginTop: spacing[18],
            padding: spacing[12],
            borderRadius: radii.xl,
            backgroundColor: colors.surface2,
          },
        ]}>
        <AppText variant="footnote" color="text3" style={{ lineHeight: 18 }}>
          Pages publiées : {LEGAL_PAGE_PATHS.privacy} et {LEGAL_PAGE_PATHS.mentions} (racine du site
          Vercel). La version de référence pour le consentement est {PRIVACY_POLICY_LABEL}.
        </AppText>
      </View>
    </View>
  );
}

/** Écran dédié `/privacy` (contenu in-app accessible hors ligne). */
export function PrivacyScreen({ onBack }: PrivacyScreenProps = {}) {
  const { theme } = useTheme();
  const { spacing } = theme;
  const [mentionsVisible, setMentionsVisible] = useState(false);

  return (
    <Screen testID="screen-privacy">
      {onBack ? (
        <View style={{ alignItems: 'flex-start', marginBottom: spacing[8] }}>
          <IconButton
            icon="arrow-back"
            accessibilityLabel="Retour"
            onPress={onBack}
            testID="privacy-back-button"
          />
        </View>
      ) : null}
      <ScreenHeader eyebrow="Soma" title="Confidentialité" icon="shield-checkmark-outline" />
      <View style={{ marginTop: spacing[16] }}>
        <PrivacyPolicyContent onOpenMentions={() => setMentionsVisible(true)} />
      </View>
      <BottomSheet
        visible={mentionsVisible}
        onClose={() => setMentionsVisible(false)}
        accessibilityLabel="Mentions légales"
        closeLabel="Fermer les mentions légales"
        testID="mentions-legales-sheet">
        <MentionsLegalesContent />
      </BottomSheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  subprocessorRow: {
    paddingVertical: 2,
  },
  note: {
    borderWidth: 0,
  },
});
