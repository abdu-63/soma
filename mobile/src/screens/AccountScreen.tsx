import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  AccessibilityInfo,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type TextInputInstance,
} from 'react-native';

import {
  authService as defaultAuthService,
  normalizeEmail,
  useAuthState,
  type AuthService,
} from '@/auth';
import {
  ACCOUNT_CLOUD_ERRORS,
  accountCloudService as defaultCloudService,
  getLocalLinkSummary,
  localLinkStatusLabel,
  type AccountCloudService,
  type LocalLinkRecord,
} from '@/cloud';
import {
  PRIVACY_POLICY_LABEL,
  PRIVACY_POLICY_VERSION,
  SUBPROCESSORS_SUMMARY,
  consentStatusLabel,
  formatLegalDate,
  getPrivacyPolicyUrl,
  isCurrentConsent,
  type LocalConsentRecord,
} from '@/legal';
import { stateStore } from '@/storage';
import {
  syncEngine as defaultSyncEngine,
  syncStatusLabel,
  type SyncErrorInfo,
  type SyncEngine,
} from '@/sync';
import { useTheme } from '@/theme';
import {
  AppText,
  BottomSheet,
  Button,
  ConfirmDialog,
  IconButton,
  Screen,
  ScreenHeader,
  Surface,
} from '@/ui';

import { useAppState } from './appState';
import { ExportDataSheet } from './ExportDataSheet';
import { PrivacyPolicyContent } from './PrivacyScreen';

export interface AccountScreenProps {
  onBack?: () => void;
  /** Service injectable pour les tests ; instance partagée par défaut. */
  service?: AuthService;
  /** Service cloud injectable pour les tests ; instance partagée par défaut. */
  cloud?: AccountCloudService;
  /** Moteur de synchronisation injectable pour les tests ; instance partagée par défaut. */
  sync?: SyncEngine;
}

const COOLDOWN_SECONDS = 60;
const SYNC_ACTION_ERROR = 'La synchronisation a échoué. Réessaie dans un instant.';

function announce(message: string): void {
  try {
    if (typeof AccessibilityInfo.announceForAccessibility === 'function') {
      AccessibilityInfo.announceForAccessibility(message);
    }
  } catch {
    // Annonce vocale indisponible dans cet environnement.
  }
}

function plural(count: number, singular: string, pluralLabel: string): string {
  return `${count} ${count <= 1 ? singular : pluralLabel}`;
}

function blockedEntityLabel(error: SyncErrorInfo): string | null {
  if (error.kind !== 'validation' || !error.entity) return null;
  const id = error.entityId ?? 'inconnu';
  switch (error.entity) {
    case 'settings':
      return 'Élément bloqué : réglages';
    case 'program':
      return `Élément bloqué : programme « ${id} »`;
    case 'log':
      return `Élément bloqué : séance d’historique « ${id} »`;
  }
}

export function AccountScreen({
  onBack,
  service = defaultAuthService,
  cloud = defaultCloudService,
  sync = defaultSyncEngine,
}: AccountScreenProps = {}) {
  const { theme, setPreference } = useTheme();
  const { colors, radii, spacing } = theme;
  const authState = useAuthState(service);
  const appState = useAppState();
  const syncState = useSyncExternalStore(sync.subscribe, sync.getSnapshot, sync.getSnapshot);

  const [emailInput, setEmailInput] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [focusEmailRequest, setFocusEmailRequest] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [linkRecord, setLinkRecord] = useState<LocalLinkRecord | null>(null);
  const [linkUserId, setLinkUserId] = useState<string | null>(null);
  const [linkContextEmail, setLinkContextEmail] = useState<string | null>(null);
  const [linkDialogVisible, setLinkDialogVisible] = useState(false);
  const [linking, setLinking] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linkNotice, setLinkNotice] = useState<string | null>(null);
  const [deleteDialogVisible, setDeleteDialogVisible] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [syncClock, setSyncClock] = useState(() => Date.now());
  const [syncActionError, setSyncActionError] = useState<string | null>(null);
  const [consentRecord, setConsentRecord] = useState<LocalConsentRecord | null>(null);
  const [consentLoaded, setConsentLoaded] = useState(false);
  const [cloudlessSession, setCloudlessSession] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const [acceptingConsent, setAcceptingConsent] = useState(false);
  const [refusingConsent, setRefusingConsent] = useState(false);
  const [consentError, setConsentError] = useState<string | null>(null);
  const [withdrawDialogVisible, setWithdrawDialogVisible] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const [privacySheetVisible, setPrivacySheetVisible] = useState(false);
  const [exportVisible, setExportVisible] = useState(false);
  const emailInputRef = useRef<TextInputInstance>(null);
  const syncAnnouncementRef = useRef<{ kind: 'ok' | 'error'; key: string } | null>(null);

  const cooldown = cooldownUntil > nowMs ? Math.ceil((cooldownUntil - nowMs) / 1000) : 0;
  const syncBusy = syncState.status === 'syncing';
  const syncStatusText = syncStatusLabel(
    syncState,
    Math.max(syncClock, syncState.lastSyncedAt ?? 0)
  );
  const blockedEntity = syncState.error ? blockedEntityLabel(syncState.error) : null;
  const deleteDisabled = deleting || linking || syncBusy;

  const authEmail = authState.email ?? '';
  const linkContextMatches = linkContextEmail === authEmail;
  const localSummary = getLocalLinkSummary(appState, {
    record: linkContextMatches ? linkRecord : null,
    userId: linkContextMatches ? linkUserId : null,
  });
  const linkStatusText = localLinkStatusLabel(localSummary);
  const canLink =
    localSummary.hasData && localSummary.status !== 'linked' && !linking && !deleting && !syncBusy;
  const activeConsent = authState.status === 'signedIn' ? consentRecord : null;
  const consentGranted = isCurrentConsent(activeConsent);
  const consentBlocked =
    authState.status === 'signedIn' && consentLoaded && !consentGranted && !cloudlessSession;
  const consentLoading = authState.status === 'signedIn' && !consentLoaded;
  const showAccountContent =
    authState.status === 'signedIn' && consentLoaded && (consentGranted || cloudlessSession);

  useEffect(() => {
    if (cooldownUntil <= 0) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      if (now >= cooldownUntil) setCooldownUntil(0);
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownUntil]);

  useEffect(() => {
    if (focusEmailRequest === 0) return;
    emailInputRef.current?.focus();
  }, [focusEmailRequest]);

  useEffect(() => {
    if (authState.status !== 'signedIn') return;
    const timer = setInterval(() => {
      setSyncClock(Date.now());
    }, 30_000);
    return () => clearInterval(timer);
  }, [authState.status, syncState.lastSyncedAt]);

  useEffect(() => {
    if (authState.status !== 'signedIn') {
      syncAnnouncementRef.current = null;
      return;
    }
    if (syncState.status === 'idle' && syncState.lastSyncedAt !== null) {
      const key = `${syncState.lastSyncedAt}:${syncState.lastRunReason ?? ''}`;
      const previous = syncAnnouncementRef.current;
      syncAnnouncementRef.current = { kind: 'ok', key };
      if (previous === null) return;
      if (syncState.lastRunReason === 'manual' && previous.key !== key) {
        announce('Synchronisation terminée.');
      }
      return;
    }
    if (syncState.status === 'error' && syncState.error) {
      const errorKind = syncState.error.kind;
      const previous = syncAnnouncementRef.current;
      if (previous === null) {
        syncAnnouncementRef.current = { kind: 'error', key: errorKind };
        return;
      }
      if (previous.kind === 'error' && previous.key === errorKind) return;
      syncAnnouncementRef.current = { kind: 'error', key: errorKind };
      announce(syncState.error.message);
    }
  }, [
    authState.status,
    syncState.status,
    syncState.lastSyncedAt,
    syncState.lastRunReason,
    syncState.error,
  ]);

  useEffect(() => {
    if (authState.status !== 'signedIn') return;
    let active = true;
    const emailKey = authState.email ?? '';
    void (async () => {
      try {
        const userId = await cloud.getCurrentUserId();
        const record = await cloud.loadLinkRecord(userId);
        if (!active) return;
        setLinkUserId(userId);
        setLinkRecord(record);
        setLinkContextEmail(emailKey);
      } catch {
        if (!active) return;
        setLinkUserId(null);
        setLinkRecord(null);
        setLinkContextEmail(emailKey);
      }
    })();
    return () => {
      active = false;
    };
  }, [authState.status, authState.email, cloud]);

  useEffect(() => {
    let active = true;
    void (async () => {
      await Promise.resolve();
      if (!active) return;
      if (authState.status !== 'signedIn') {
        setConsentLoaded(false);
        setCloudlessSession(false);
        setConsentChecked(false);
        setAcceptingConsent(false);
        setRefusingConsent(false);
        setConsentError(null);
        setWithdrawError(null);
        setWithdrawDialogVisible(false);
        let latest: LocalConsentRecord | null = null;
        try {
          latest = await cloud.loadLatestConsent();
        } catch {
          latest = null;
        }
        if (!active) return;
        setConsentRecord(latest);
        setConsentLoaded(true);
        return;
      }
      setConsentLoaded(false);
      setCloudlessSession(false);
      setConsentChecked(false);
      setConsentError(null);
      setWithdrawError(null);
      if (!cloud.isConfigured()) {
        setConsentRecord(null);
        setCloudlessSession(true);
        setConsentLoaded(true);
        return;
      }
      let record: LocalConsentRecord | null = null;
      try {
        const userId = await cloud.getCurrentUserId();
        record = await cloud.loadConsent(userId);
        if (record && record.status === 'granted' && !record.serverSynced) {
          record = (await cloud.syncPendingConsent(userId)) ?? record;
        }
      } catch {
        record = null;
      }
      if (!active) return;
      setConsentRecord(record);
      setConsentLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, [authState.status, authState.email, cloud]);

  const showError = (message: string) => {
    setNotice(null);
    setError(message);
    announce(message);
  };

  const showNotice = (message: string) => {
    setError(null);
    setNotice(message);
    announce(message);
  };

  const showLinkError = (message: string) => {
    setLinkNotice(null);
    setLinkError(message);
    setError(null);
    setNotice(null);
    announce(message);
  };

  const showLinkNotice = (message: string) => {
    setLinkError(null);
    setLinkNotice(message);
    setError(null);
    setNotice(null);
    announce(message);
  };

  const showDeleteError = (message: string) => {
    setDeleteError(message);
    setError(null);
    setNotice(null);
    announce(message);
  };

  const startCooldown = (seconds: number = COOLDOWN_SECONDS) => {
    const now = Date.now();
    setNowMs(now);
    setCooldownUntil(now + Math.max(1, Math.ceil(seconds)) * 1000);
  };

  const clearCooldown = () => {
    setNowMs(Date.now());
    setCooldownUntil(0);
  };

  const handleEmailChange = (next: string) => {
    setEmailInput(next);
    if (error) setError(null);
    if (cooldownUntil > 0 && normalizeEmail(next) !== normalizeEmail(emailInput)) {
      clearCooldown();
    }
  };

  const handleSendCode = async () => {
    if (sending || cooldown > 0) return;
    setError(null);
    setNotice(null);
    setSending(true);
    const target = normalizeEmail(emailInput);
    const result = await service.requestEmailCode(emailInput);
    setSending(false);
    if (!result.ok) {
      if (result.retryAfterSec !== undefined) startCooldown(result.retryAfterSec);
      showError(result.error);
      return;
    }
    setCodeInput('');
    setSentTo(target);
    setStep('code');
    showNotice(`Code envoyé à ${target}. Vérifie ta boîte mail et tes spams.`);
    startCooldown();
  };

  const handleResendCode = async () => {
    if (!sentTo || sending || cooldown > 0) return;
    setError(null);
    setNotice(null);
    setSending(true);
    const result = await service.requestEmailCode(sentTo);
    setSending(false);
    if (!result.ok) {
      if (result.retryAfterSec !== undefined) startCooldown(result.retryAfterSec);
      showError(result.error);
      return;
    }
    setCodeInput('');
    showNotice('Un nouveau code a été envoyé.');
    startCooldown();
  };

  const handleVerifyCode = async () => {
    if (verifying || !sentTo) return;
    setError(null);
    setNotice(null);
    setVerifying(true);
    const result = await service.verifyEmailCode(sentTo, codeInput);
    setVerifying(false);
    if (!result.ok) {
      if (result.retryAfterSec !== undefined) startCooldown(result.retryAfterSec);
      showError(result.error);
      return;
    }
    setEmailInput('');
    setCodeInput('');
    setSentTo(null);
    setStep('email');
    clearCooldown();
  };

  const handleChangeEmail = () => {
    setStep('email');
    setCodeInput('');
    setError(null);
    setNotice(null);
    setFocusEmailRequest((value) => value + 1);
  };

  const resetSignedInFeedback = () => {
    setLinkError(null);
    setLinkNotice(null);
    setDeleteError(null);
    setSyncActionError(null);
    setWithdrawError(null);
    setConsentError(null);
    setExportVisible(false);
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setError(null);
    setNotice(null);
    setSigningOut(true);
    const result = await service.signOut();
    setSigningOut(false);
    if (!result.ok) {
      showError(result.error);
      return;
    }
    setEmailInput('');
    setCodeInput('');
    setSentTo(null);
    setStep('email');
    clearCooldown();
    resetSignedInFeedback();
    setCloudlessSession(false);
  };

  const handleSyncNow = async () => {
    if (syncBusy) return;
    setSyncActionError(null);
    try {
      const result = await sync.syncNow();
      if (
        !result.ok &&
        (result.reason === 'unconfigured' ||
          result.reason === 'noSession' ||
          result.reason === 'consent')
      ) {
        const message = result.error ?? SYNC_ACTION_ERROR;
        setSyncActionError(message);
        announce(message);
      }
    } catch {
      setSyncActionError(SYNC_ACTION_ERROR);
      announce(SYNC_ACTION_ERROR);
    }
  };

  const handleOpenPrivacy = async () => {
    const url = getPrivacyPolicyUrl();
    if (url) {
      try {
        await Linking.openURL(url);
        return;
      } catch {
        // Lien externe indisponible : repli sur la politique intégrée à l'app.
      }
    }
    setPrivacySheetVisible(true);
  };

  const handleAcceptConsent = async () => {
    if (!consentChecked || acceptingConsent || refusingConsent) return;
    setConsentError(null);
    setAcceptingConsent(true);
    let accepted = false;
    try {
      const result = await cloud.acceptConsent();
      if (!result.ok) {
        setConsentError(result.error);
        announce(result.error);
        return;
      }
      setConsentRecord(result.record);
      setConsentLoaded(true);
      setConsentChecked(false);
      const dateLabel = formatLegalDate(result.record.grantedAt);
      const message = result.serverSynced
        ? `Consentement enregistré le ${dateLabel}.`
        : `Consentement enregistré sur cet appareil le ${dateLabel}. La confirmation au serveur se fera dès que la connexion reviendra.`;
      showNotice(message);
      accepted = true;
    } catch {
      setConsentError('Le consentement n’a pas pu être enregistré. Réessaie dans un instant.');
      announce('Le consentement n’a pas pu être enregistré. Réessaie dans un instant.');
    } finally {
      setAcceptingConsent(false);
    }
    if (accepted) {
      try {
        await sync.syncNow();
      } catch {
        // La synchronisation reprendra automatiquement au prochain déclencheur.
      }
    }
  };

  const handleRefuseConsent = async () => {
    if (refusingConsent || acceptingConsent) return;
    setConsentError(null);
    setRefusingConsent(true);
    try {
      // Le code OTP a déjà créé/authentifié le compte : on le supprime côté serveur
      // pour rester réellement sans compte, ou on affiche un message honnête si
      // la suppression ne peut pas être confirmée (hors ligne).
      const deletedUserId = linkUserId ?? (await cloud.getCurrentUserId());
      const deletion = await cloud.deleteOwnAccount();
      if (!deletion.ok) {
        const message = `Ton compte n’a pas pu être supprimé : ${deletion.error} Aucune donnée de séance n’a été envoyée. Vérifie ta connexion puis réessaie, ou supprime ton compte depuis Compte → Zone de danger.`;
        setConsentError(message);
        announce(message);
        return;
      }
      if (deletedUserId) await sync.resetUser(deletedUserId);
      await service.clearLocalSession();
      resetSignedInFeedback();
      setLinkRecord(null);
      setLinkUserId(null);
      setLinkContextEmail(null);
      setConsentRecord(null);
      setConsentLoaded(true);
      setEmailInput('');
      setCodeInput('');
      setSentTo(null);
      setStep('email');
      clearCooldown();
      showNotice(
        'Ton compte a été supprimé : tu restes en mode local, tes données de cet appareil sont conservées et aucune donnée de séance n’a été envoyée.'
      );
    } catch {
      const message =
        'Ton compte n’a pas pu être supprimé et aucune donnée de séance n’a été envoyée. Vérifie ta connexion puis réessaie.';
      setConsentError(message);
      announce(message);
    } finally {
      setRefusingConsent(false);
    }
  };

  const handleWithdrawConsent = async () => {
    if (withdrawing) return;
    setWithdrawDialogVisible(false);
    setWithdrawError(null);
    setWithdrawing(true);
    try {
      const result = await cloud.revokeConsent();
      if (!result.ok) {
        setWithdrawError(result.error);
        announce(result.error);
        return;
      }
      setConsentRecord(result.record);
      setConsentLoaded(true);
      const signOutResult = await service.signOut();
      if (!signOutResult.ok) {
        setWithdrawError(signOutResult.error);
        announce(signOutResult.error);
        return;
      }
      resetSignedInFeedback();
      setEmailInput('');
      setCodeInput('');
      setSentTo(null);
      setStep('email');
      clearCooldown();
      const message = result.serverRevoked
        ? 'Consentement retiré. Tu restes en mode local ; la synchronisation est désactivée jusqu’à un nouvel accord.'
        : result.serverConfirmed
          ? 'Consentement retiré sur cet appareil (aucune version active côté serveur). Tu restes en mode local ; la synchronisation est désactivée jusqu’à un nouvel accord.'
          : 'Consentement retiré sur cet appareil ; la confirmation au serveur se fera à la prochaine connexion. Tu restes en mode local ; la synchronisation est désactivée jusqu’à un nouvel accord.';
      showNotice(message);
    } catch {
      const message = 'Le retrait du consentement a échoué. Réessaie dans un instant.';
      setWithdrawError(message);
      announce(message);
    } finally {
      setWithdrawing(false);
    }
  };

  const handleLinkLocalData = async () => {
    if (linking) return;
    setLinkDialogVisible(false);
    setError(null);
    setNotice(null);
    setLinkError(null);
    setLinkNotice(null);
    setLinking(true);
    try {
      const result = await cloud.linkLocalData(appState);
      if (!result.ok) {
        showLinkError(result.error);
        return;
      }
      setLinkRecord(result.record);
      setLinkUserId(result.record.userId);
      setLinkContextEmail(authEmail);
      const { settings, sessions, programs, logs } = result.imported;
      if (settings === 0 && sessions === 0 && programs === 0 && logs === 0) {
        showLinkNotice('Tes données du compte étaient déjà à jour.');
        return;
      }
      const parts: string[] = [];
      if (settings > 0) {
        parts.push(plural(settings, 'réglage', 'réglages'));
      }
      if (programs > 0) {
        parts.push(plural(programs, 'programme', 'programmes'));
      }
      if (sessions > 0) {
        parts.push(plural(sessions, 'séance de programme', 'séances de programme'));
      }
      if (logs > 0) {
        parts.push(plural(logs, 'séance d’historique', 'séances d’historique'));
      }
      const total = settings + programs + sessions + logs;
      showLinkNotice(`Import terminé : ${parts.join(', ')} ${total === 1 ? 'ajouté' : 'ajoutés'}.`);
    } catch {
      showLinkError(ACCOUNT_CLOUD_ERRORS.linkFailed);
    } finally {
      setLinking(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleting) return;
    setDeleteDialogVisible(false);
    setError(null);
    setNotice(null);
    setDeleteError(null);
    setDeleting(true);
    try {
      const deletedUserId = linkUserId ?? (await cloud.getCurrentUserId());
      const result = await cloud.deleteOwnAccount();
      if (!result.ok) {
        showDeleteError(result.error);
        return;
      }
      if (deletedUserId) await sync.resetUser(deletedUserId);
      await service.clearLocalSession();
      await stateStore.clear();
      setPreference('dark');
      setLinkRecord(null);
      setLinkUserId(null);
      setLinkContextEmail(null);
      resetSignedInFeedback();
      setConsentRecord(null);
      setConsentLoaded(true);
      setCloudlessSession(false);
      setEmailInput('');
      setCodeInput('');
      setSentTo(null);
      setStep('email');
      clearCooldown();
      showNotice('Ton compte et tes données ont été supprimés.');
    } catch {
      showDeleteError(ACCOUNT_CLOUD_ERRORS.deleteFailed);
    } finally {
      setDeleting(false);
    }
  };

  const inputStyle = {
    minHeight: 48,
    paddingHorizontal: spacing[14],
    paddingVertical: spacing[10],
    borderRadius: radii.lg,
    borderWidth: 1,
    fontSize: 16,
    lineHeight: 22,
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.root}>
      <Screen testID="screen-account">
        {onBack ? (
          <View style={{ alignItems: 'flex-start', marginBottom: spacing[8] }}>
            <IconButton
              icon="arrow-back"
              accessibilityLabel="Retour"
              onPress={onBack}
              testID="account-back-button"
            />
          </View>
        ) : null}
        <ScreenHeader eyebrow="Soma" title="Compte" icon="person-circle-outline" />

        <Surface
          padding={18}
          radius="3xl"
          style={{ marginTop: spacing[20] }}
          testID="account-intro">
          <AppText variant="callout" color="text2" style={{ lineHeight: 21 }}>
            Le compte est optionnel. Sans compte, tes données restent sur cet appareil. Le compte
            servira à synchroniser, partager et utiliser le coach IA.
          </AppText>
        </Surface>

        {authState.status === 'loading' ? (
          <Surface
            padding={20}
            radius="3xl"
            style={{ marginTop: spacing[16] }}
            testID="account-loading">
            <AppText variant="callout" color="text2" align="center">
              Vérification du compte…
            </AppText>
          </Surface>
        ) : null}

        {authState.status === 'unconfigured' ? (
          <Surface
            padding={20}
            radius="3xl"
            style={{ marginTop: spacing[16] }}
            testID="account-unconfigured">
            <AppText variant="bodyStrong" style={{ fontSize: 16, fontWeight: '700' }}>
              Compte non configuré
            </AppText>
            <AppText
              variant="callout"
              color="text2"
              style={{ marginTop: spacing[6], lineHeight: 21 }}>
              La connexion par compte n’est pas configurée sur cet appareil. Tu peux continuer à
              utiliser Soma normalement : tes données restent sur cet appareil.
            </AppText>
          </Surface>
        ) : null}

        {authState.status === 'signedOut' ? (
          <Surface
            padding={20}
            radius="3xl"
            style={{ marginTop: spacing[16] }}
            testID="account-signed-out">
            {step === 'email' ? (
              <View style={{ gap: spacing[12] }}>
                <View>
                  <AppText variant="bodyStrong" style={{ fontSize: 16, fontWeight: '700' }}>
                    Se connecter
                  </AppText>
                  <AppText
                    variant="footnote"
                    color="text2"
                    style={{ marginTop: spacing[6], lineHeight: 19 }}>
                    Reçois un code à 6 chiffres par e-mail. Aucun mot de passe à retenir.
                  </AppText>
                </View>

                <View style={{ gap: spacing[6] }}>
                  <AppText variant="subhead" color="text2">
                    Adresse e-mail
                  </AppText>
                  <TextInput
                    ref={emailInputRef}
                    value={emailInput}
                    onChangeText={handleEmailChange}
                    onSubmitEditing={() => {
                      void handleSendCode();
                    }}
                    keyboardType="email-address"
                    autoComplete="email"
                    textContentType="emailAddress"
                    autoCapitalize="none"
                    autoCorrect={false}
                    returnKeyType="send"
                    editable={!sending}
                    placeholder="prenom@exemple.fr"
                    placeholderTextColor={colors.text3}
                    selectionColor={colors.accent}
                    accessibilityLabel="Adresse e-mail"
                    testID="account-email-input"
                    style={[
                      inputStyle,
                      {
                        borderColor: error
                          ? colors.danger
                          : theme.highContrast
                            ? colors.lineStrong
                            : colors.line,
                        backgroundColor: colors.surface2,
                        color: colors.text,
                      },
                    ]}
                  />
                </View>

                <Button
                  label={
                    sending
                      ? 'Envoi…'
                      : cooldown > 0
                        ? `Recevoir un code (${cooldown} s)`
                        : 'Recevoir un code'
                  }
                  onPress={() => {
                    void handleSendCode();
                  }}
                  disabled={sending || cooldown > 0}
                  block
                  testID="account-send-code-button"
                />
              </View>
            ) : (
              <View style={{ gap: spacing[12] }}>
                <View>
                  <AppText variant="bodyStrong" style={{ fontSize: 16, fontWeight: '700' }}>
                    Entre le code reçu
                  </AppText>
                  <AppText
                    variant="footnote"
                    color="text2"
                    style={{ marginTop: spacing[6], lineHeight: 19 }}>
                    {sentTo ? `Code envoyé à ${sentTo}.` : 'Code envoyé par e-mail.'}
                  </AppText>
                </View>

                <View style={{ gap: spacing[6] }}>
                  <AppText variant="subhead" color="text2">
                    Code à 6 chiffres
                  </AppText>
                  <TextInput
                    value={codeInput}
                    onChangeText={(next) => {
                      setCodeInput(next.replace(/\D/g, '').slice(0, 6));
                      if (error) setError(null);
                    }}
                    onSubmitEditing={() => {
                      void handleVerifyCode();
                    }}
                    keyboardType="number-pad"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    textContentType="oneTimeCode"
                    maxLength={6}
                    autoFocus
                    editable={!verifying}
                    placeholder="123456"
                    placeholderTextColor={colors.text3}
                    selectionColor={colors.accent}
                    accessibilityLabel="Code à 6 chiffres"
                    testID="account-code-input"
                    style={[
                      inputStyle,
                      styles.codeInput,
                      {
                        borderColor: error
                          ? colors.danger
                          : theme.highContrast
                            ? colors.lineStrong
                            : colors.line,
                        backgroundColor: colors.surface2,
                        color: colors.text,
                      },
                    ]}
                  />
                </View>

                <Button
                  label={verifying ? 'Connexion…' : 'Se connecter'}
                  onPress={() => {
                    void handleVerifyCode();
                  }}
                  disabled={verifying}
                  block
                  testID="account-verify-button"
                />

                <View style={{ gap: spacing[4] }}>
                  <Button
                    label={
                      sending
                        ? 'Envoi…'
                        : cooldown > 0
                          ? `Renvoyer le code (${cooldown} s)`
                          : 'Renvoyer le code'
                    }
                    variant="quiet"
                    onPress={() => {
                      void handleResendCode();
                    }}
                    disabled={sending || cooldown > 0}
                    block
                    testID="account-resend-button"
                  />
                  <Button
                    label="Changer d’e-mail"
                    variant="quiet"
                    onPress={handleChangeEmail}
                    disabled={sending || verifying}
                    block
                    testID="account-change-email-button"
                  />
                </View>
              </View>
            )}

            {error ? (
              <View
                testID="account-error"
                style={[
                  styles.feedback,
                  {
                    marginTop: spacing[12],
                    padding: spacing[12],
                    borderRadius: radii.xl,
                    backgroundColor: colors.dangerSoft,
                  },
                ]}>
                <AppText variant="callout" color="danger" style={{ fontWeight: '600' }}>
                  {error}
                </AppText>
              </View>
            ) : null}

            {notice && !error ? (
              <View
                testID="account-notice"
                style={[
                  styles.feedback,
                  {
                    marginTop: spacing[12],
                    padding: spacing[12],
                    borderRadius: radii.xl,
                    backgroundColor: colors.successSoft,
                  },
                ]}>
                <AppText variant="callout" color="text" style={{ fontWeight: '600' }}>
                  {notice}
                </AppText>
              </View>
            ) : null}
          </Surface>
        ) : null}

        {consentLoading ? (
          <Surface
            padding={20}
            radius="3xl"
            style={{ marginTop: spacing[16] }}
            testID="account-consent-loading">
            <AppText variant="callout" color="text2" align="center">
              Vérification du consentement…
            </AppText>
          </Surface>
        ) : null}

        {consentBlocked ? (
          <Surface
            padding={20}
            radius="3xl"
            style={{ marginTop: spacing[16] }}
            testID="account-consent-gate">
            <AppText
              variant="bodyStrong"
              accessibilityRole="header"
              style={{ fontSize: 17, fontWeight: '700' }}>
              Avant de continuer
            </AppText>
            <AppText
              variant="callout"
              color="text2"
              style={{ marginTop: spacing[8], lineHeight: 21 }}>
              Ton adresse e-mail a été vérifiée par code à usage unique (authentification Supabase,
              base contractuelle). Pour synchroniser tes données de séance et utiliser les fonctions
              du compte, accepte la politique de confidentialité. Sans accord, le compte est
              supprimé si possible et tu restes en mode local : aucune donnée de séance n’est
              envoyée.
            </AppText>
            <AppText
              variant="footnote"
              color="text2"
              testID="consent-policy-version"
              style={{ marginTop: spacing[10], fontWeight: '700', lineHeight: 18 }}>
              {`Politique de confidentialité · ${PRIVACY_POLICY_LABEL}`}
            </AppText>
            {activeConsent?.status === 'revoked' ? (
              <View
                testID="consent-revoked-note"
                style={[
                  styles.feedback,
                  {
                    marginTop: spacing[10],
                    padding: spacing[12],
                    borderRadius: radii.xl,
                    backgroundColor: colors.surface2,
                  },
                ]}>
                <AppText variant="footnote" color="text2" style={{ lineHeight: 18 }}>
                  {`Consentement retiré le ${formatLegalDate(activeConsent.revokedAt ?? activeConsent.grantedAt)}. Réaccepte la politique pour réactiver la synchronisation.`}
                </AppText>
              </View>
            ) : null}
            {activeConsent &&
            activeConsent.status !== 'revoked' &&
            activeConsent.version !== PRIVACY_POLICY_VERSION ? (
              <View
                testID="consent-outdated-note"
                style={[
                  styles.feedback,
                  {
                    marginTop: spacing[10],
                    padding: spacing[12],
                    borderRadius: radii.xl,
                    backgroundColor: colors.surface2,
                  },
                ]}>
                <AppText variant="footnote" color="text2" style={{ lineHeight: 18 }}>
                  {`La politique a changé (version acceptée : ${activeConsent.version}). Réaccepte la version ${PRIVACY_POLICY_LABEL} pour continuer.`}
                </AppText>
              </View>
            ) : null}
            <View style={{ marginTop: spacing[12], gap: spacing[10] }}>
              <AppText variant="footnote" color="text2" style={{ lineHeight: 19 }}>
                Données synchronisées avec ton accord : réglages, programmes personnalisés,
                historique des séances et preuve de consentement (Supabase, région UE). L’e-mail et
                le compte technique servent au code de connexion. Tu peux retirer ton consentement à
                tout moment dans Confidentialité. Âge minimum : 15 ans.
              </AppText>
              <Button
                label="Lire la politique de confidentialité"
                variant="soft"
                onPress={() => {
                  void handleOpenPrivacy();
                }}
                block
                testID="consent-policy-link"
                accessibilityHint="Ouvre la politique publiée ou son contenu dans l’application"
              />
              <Pressable
                accessibilityRole="checkbox"
                accessibilityLabel={`J’ai lu et j’accepte la politique de confidentialité ${PRIVACY_POLICY_LABEL}`}
                accessibilityState={{
                  checked: consentChecked,
                  disabled: acceptingConsent || refusingConsent,
                }}
                disabled={acceptingConsent || refusingConsent}
                onPress={() => {
                  setConsentChecked((current) => !current);
                  if (consentError) setConsentError(null);
                }}
                testID="consent-checkbox"
                style={({ pressed }) => [
                  styles.checkboxRow,
                  {
                    minHeight: 44,
                    padding: spacing[10],
                    borderRadius: radii.lg,
                    backgroundColor: pressed ? colors.accentSoft : colors.surface2,
                    borderColor: consentChecked
                      ? colors.accent
                      : theme.highContrast
                        ? colors.lineStrong
                        : colors.line,
                  },
                  (acceptingConsent || refusingConsent) && styles.disabled,
                ]}>
                <View
                  accessible={false}
                  style={[
                    styles.checkboxBox,
                    {
                      borderColor: consentChecked ? colors.accentFill : colors.lineStrong,
                      backgroundColor: consentChecked ? colors.accentFill : 'transparent',
                    },
                  ]}>
                  {consentChecked ? (
                    <Ionicons
                      name="checkmark"
                      size={16}
                      color={colors.accentContrast}
                      accessible={false}
                    />
                  ) : null}
                </View>
                <AppText variant="callout" style={{ flex: 1, fontSize: 14, lineHeight: 20 }}>
                  {`J’accepte la politique de confidentialité (${PRIVACY_POLICY_LABEL})`}
                </AppText>
              </Pressable>
              <Button
                label={acceptingConsent ? 'Enregistrement…' : 'J’accepte et je continue'}
                onPress={() => {
                  void handleAcceptConsent();
                }}
                disabled={!consentChecked || acceptingConsent || refusingConsent}
                block
                testID="consent-accept-button"
              />
              <Button
                label={refusingConsent ? 'Retour en mode local…' : 'Refuser et rester en local'}
                variant="quiet"
                onPress={() => {
                  void handleRefuseConsent();
                }}
                disabled={refusingConsent || acceptingConsent}
                block
                testID="consent-refuse-button"
                accessibilityHint="Supprime le compte créé pour le code et reste en local sans envoyer de données de séance"
              />
            </View>
            {consentError ? (
              <View
                testID="consent-error"
                style={[
                  styles.feedback,
                  {
                    marginTop: spacing[12],
                    padding: spacing[12],
                    borderRadius: radii.xl,
                    backgroundColor: colors.dangerSoft,
                  },
                ]}>
                <AppText variant="callout" color="danger" style={{ fontWeight: '600' }}>
                  {consentError}
                </AppText>
              </View>
            ) : null}
          </Surface>
        ) : null}

        {showAccountContent ? (
          <>
            <Surface
              padding={20}
              radius="3xl"
              style={{ marginTop: spacing[16] }}
              testID="account-signed-in">
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View
                  accessible={false}
                  style={[styles.badge, { backgroundColor: colors.successSoft, borderRadius: 22 }]}>
                  <Ionicons name="checkmark" size={20} color={colors.text} accessible={false} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <AppText variant="eyebrow" color="text3">
                    Connecté
                  </AppText>
                  <AppText
                    variant="bodyStrong"
                    testID="account-email"
                    numberOfLines={1}
                    style={{ marginTop: 2, fontSize: 16, fontWeight: '700' }}>
                    {authState.email ?? 'Compte connecté'}
                  </AppText>
                </View>
              </View>

              <AppText
                variant="callout"
                color="text2"
                style={{ marginTop: spacing[14], lineHeight: 21 }}>
                Synchronisation active sur cet appareil. Partage de programme et coach IA : bientôt
                disponible. Tes données restent aussi stockées localement.
              </AppText>

              <Button
                label={signingOut ? 'Déconnexion…' : 'Se déconnecter'}
                variant="soft"
                onPress={() => {
                  void handleSignOut();
                }}
                disabled={signingOut}
                block
                style={{ marginTop: spacing[16] }}
                testID="account-sign-out-button"
              />

              {error ? (
                <View
                  testID="account-error"
                  style={[
                    styles.feedback,
                    {
                      marginTop: spacing[12],
                      padding: spacing[12],
                      borderRadius: radii.xl,
                      backgroundColor: colors.dangerSoft,
                    },
                  ]}>
                  <AppText variant="callout" color="danger" style={{ fontWeight: '600' }}>
                    {error}
                  </AppText>
                </View>
              ) : null}

              {notice && !error ? (
                <View
                  testID="account-notice"
                  style={[
                    styles.feedback,
                    {
                      marginTop: spacing[12],
                      padding: spacing[12],
                      borderRadius: radii.xl,
                      backgroundColor: colors.successSoft,
                    },
                  ]}>
                  <AppText variant="callout" color="text" style={{ fontWeight: '600' }}>
                    {notice}
                  </AppText>
                </View>
              ) : null}
            </Surface>

            <Surface
              padding={20}
              radius="3xl"
              style={{ marginTop: spacing[16] }}
              testID="account-sync">
              <AppText
                variant="bodyStrong"
                accessibilityRole="header"
                style={{ fontSize: 16, fontWeight: '700' }}>
                Synchronisation
              </AppText>
              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: spacing[6],
                  marginTop: spacing[10],
                }}>
                <AppText variant="footnote" color="text2">
                  État
                </AppText>
                <AppText
                  variant="footnote"
                  testID="account-sync-status"
                  accessibilityLabel={`Synchronisation : ${syncStatusText}`}
                  color={syncState.status === 'error' ? 'danger' : 'text'}
                  style={{ fontWeight: '700', flexShrink: 1, textAlign: 'right' }}>
                  {syncStatusText}
                </AppText>
              </View>
              {syncState.error ? (
                <View
                  testID="account-sync-error"
                  style={[
                    styles.feedback,
                    {
                      marginTop: spacing[12],
                      padding: spacing[12],
                      borderRadius: radii.xl,
                      backgroundColor: colors.dangerSoft,
                    },
                  ]}>
                  <AppText variant="callout" color="danger" style={{ fontWeight: '600' }}>
                    {syncState.error.message}
                  </AppText>
                  {blockedEntity ? (
                    <AppText
                      variant="footnote"
                      color="danger"
                      testID="account-sync-blocked"
                      style={{ marginTop: spacing[6], fontWeight: '700' }}>
                      {blockedEntity}
                    </AppText>
                  ) : null}
                </View>
              ) : null}
              {syncActionError && !syncState.error ? (
                <View
                  testID="account-sync-action-error"
                  style={[
                    styles.feedback,
                    {
                      marginTop: spacing[12],
                      padding: spacing[12],
                      borderRadius: radii.xl,
                      backgroundColor: colors.dangerSoft,
                    },
                  ]}>
                  <AppText variant="callout" color="danger" style={{ fontWeight: '600' }}>
                    {syncActionError}
                  </AppText>
                </View>
              ) : null}
              <AppText
                variant="footnote"
                color="text2"
                style={{ marginTop: spacing[10], lineHeight: 18 }}>
                Tes modifications sont envoyées quand la connexion revient, puis les données de ton
                compte sont récupérées. La séance en cours reste sur cet appareil.
              </AppText>
              {syncState.lastCycle.conflicts > 0 ? (
                <AppText
                  variant="footnote"
                  color="text2"
                  testID="account-sync-conflicts"
                  style={{ marginTop: spacing[6], fontWeight: '600' }}>
                  {plural(syncState.lastCycle.conflicts, 'conflit arbitré', 'conflits arbitrés')}{' '}
                  lors de la dernière synchronisation
                </AppText>
              ) : null}
              <Button
                label={syncBusy ? 'Synchronisation…' : 'Synchroniser maintenant'}
                accessibilityLabel={
                  syncBusy ? 'Synchronisation en cours' : 'Synchroniser maintenant'
                }
                accessibilityHint="Envoie tes modifications et récupère celles de ton compte"
                onPress={() => {
                  void handleSyncNow();
                }}
                disabled={syncBusy || signingOut || deleting || linking}
                block
                style={{ marginTop: spacing[14] }}
                testID="account-sync-button"
              />
            </Surface>

            <Surface
              padding={20}
              radius="3xl"
              style={{ marginTop: spacing[16] }}
              testID="account-local-data">
              <AppText
                variant="bodyStrong"
                accessibilityRole="header"
                style={{ fontSize: 16, fontWeight: '700' }}>
                Tes données locales
              </AppText>
              <AppText
                variant="callout"
                color="text2"
                testID="account-local-counts"
                style={{ marginTop: spacing[8], lineHeight: 21 }}>
                {plural(localSummary.counts.sessions, 'séance', 'séances')} ·{' '}
                {plural(
                  localSummary.counts.programs,
                  'programme personnalisé',
                  'programmes personnalisés'
                )}
              </AppText>
              {!localSummary.hasData ? (
                <AppText
                  variant="footnote"
                  color="text3"
                  testID="account-local-empty"
                  style={{ marginTop: spacing[4], lineHeight: 18 }}>
                  Aucune donnée locale à importer pour l’instant.
                </AppText>
              ) : null}
              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: spacing[6],
                  marginTop: spacing[12],
                }}>
                <AppText variant="footnote" color="text2">
                  Statut de la liaison
                </AppText>
                <AppText
                  variant="footnote"
                  testID="account-link-status"
                  style={{ fontWeight: '700' }}>
                  {linkStatusText}
                </AppText>
              </View>
              <AppText
                variant="footnote"
                color="text2"
                style={{ marginTop: spacing[10], lineHeight: 18 }}>
                Importer copie tes séances et programmes dans ton compte. Tes données locales
                restent sur cet appareil et les données déjà présentes sur le compte sont
                complétées.
              </AppText>
              <Button
                label={linking ? 'Importation…' : 'Importer mes données dans mon compte'}
                onPress={() => setLinkDialogVisible(true)}
                disabled={!canLink}
                accessibilityHint="Copie tes données locales dans ton compte, sans les effacer de cet appareil"
                block
                style={{ marginTop: spacing[14] }}
                testID="account-link-button"
              />

              {linkError ? (
                <View
                  testID="account-link-error"
                  style={[
                    styles.feedback,
                    {
                      marginTop: spacing[12],
                      padding: spacing[12],
                      borderRadius: radii.xl,
                      backgroundColor: colors.dangerSoft,
                    },
                  ]}>
                  <AppText variant="callout" color="danger" style={{ fontWeight: '600' }}>
                    {linkError}
                  </AppText>
                </View>
              ) : null}

              {linkNotice && !linkError ? (
                <View
                  testID="account-link-notice"
                  style={[
                    styles.feedback,
                    {
                      marginTop: spacing[12],
                      padding: spacing[12],
                      borderRadius: radii.xl,
                      backgroundColor: colors.successSoft,
                    },
                  ]}>
                  <AppText variant="callout" color="text" style={{ fontWeight: '600' }}>
                    {linkNotice}
                  </AppText>
                </View>
              ) : null}
            </Surface>

            <Surface
              padding={20}
              radius="3xl"
              style={{ marginTop: spacing[16] }}
              testID="account-danger-zone">
              <AppText
                variant="bodyStrong"
                accessibilityRole="header"
                style={{ fontSize: 16, fontWeight: '700', color: colors.danger }}>
                Zone de danger
              </AppText>
              <AppText
                variant="footnote"
                color="text2"
                style={{ marginTop: spacing[6], lineHeight: 18 }}>
                La suppression de ton compte est définitive : elle efface les données serveur
                (historique, programmes, réglages, consentements) et les données de cet appareil.
              </AppText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={deleting ? 'Suppression…' : 'Supprimer mon compte'}
                accessibilityState={{ disabled: deleteDisabled }}
                disabled={deleteDisabled}
                onPress={() => setDeleteDialogVisible(true)}
                testID="account-delete-button"
                style={({ pressed }) => [
                  styles.dangerButton,
                  {
                    marginTop: spacing[14],
                    minHeight: 46,
                    borderRadius: radii.sm,
                    backgroundColor: colors.dangerSoft,
                    borderColor: theme.highContrast ? colors.danger : 'transparent',
                  },
                  deleteDisabled && styles.disabled,
                  pressed && styles.pressed,
                ]}>
                <AppText variant="button" color="danger" style={{ fontSize: 15 }}>
                  {deleting ? 'Suppression…' : 'Supprimer mon compte'}
                </AppText>
              </Pressable>

              {deleteError ? (
                <View
                  testID="account-delete-error"
                  style={[
                    styles.feedback,
                    {
                      marginTop: spacing[12],
                      padding: spacing[12],
                      borderRadius: radii.xl,
                      backgroundColor: colors.dangerSoft,
                    },
                  ]}>
                  <AppText variant="callout" color="danger" style={{ fontWeight: '600' }}>
                    {deleteError}
                  </AppText>
                </View>
              ) : null}
            </Surface>

            <ConfirmDialog
              visible={linkDialogVisible}
              title="Importer tes données ?"
              description="Tes données locales restent sur cet appareil : une copie est envoyée dans ton compte. Les données déjà présentes sur le compte sont complétées."
              confirmLabel="Importer"
              cancelLabel="Annuler"
              onCancel={() => setLinkDialogVisible(false)}
              onConfirm={() => {
                void handleLinkLocalData();
              }}
              testID="account-link-confirm"
            />

            <ConfirmDialog
              visible={deleteDialogVisible}
              title="Supprimer ton compte ?"
              description="Action irréversible : le compte et toutes ses données serveur (historique, programmes, réglages, consentements…) sont supprimés, ainsi que les données de cet appareil."
              confirmLabel="Supprimer définitivement"
              cancelLabel="Annuler"
              onCancel={() => setDeleteDialogVisible(false)}
              onConfirm={() => {
                void handleDeleteAccount();
              }}
              testID="account-delete-confirm"
            />
          </>
        ) : null}

        <Surface
          padding={20}
          radius="3xl"
          style={{ marginTop: spacing[16] }}
          testID="account-privacy">
          <AppText
            variant="bodyStrong"
            accessibilityRole="header"
            style={{ fontSize: 16, fontWeight: '700' }}>
            Confidentialité et données
          </AppText>
          <AppText
            variant="footnote"
            color="text2"
            testID="privacy-policy-version"
            style={{ marginTop: spacing[8], fontWeight: '700', lineHeight: 18 }}>
            {`Politique de confidentialité · ${PRIVACY_POLICY_LABEL}`}
          </AppText>
          {authState.status === 'signedIn' && !consentLoaded ? (
            <AppText
              variant="footnote"
              color="text3"
              testID="account-consent-checking"
              style={{ marginTop: spacing[6], lineHeight: 18 }}>
              Vérification du consentement…
            </AppText>
          ) : authState.status === 'signedIn' && activeConsent ? (
            <View style={{ marginTop: spacing[6], gap: spacing[2] }}>
              <AppText
                variant="footnote"
                color="text2"
                testID="account-consent-status"
                style={{ lineHeight: 18 }}>
                {`${consentStatusLabel(activeConsent)}${
                  activeConsent.status === 'granted' && !activeConsent.serverSynced
                    ? ' · confirmation serveur en attente'
                    : ''
                }`}
              </AppText>
              <AppText
                variant="footnote"
                color="text3"
                testID="account-consent-version"
                style={{ lineHeight: 18 }}>
                {`Version acceptée : ${activeConsent.version}`}
              </AppText>
            </View>
          ) : authState.status === 'signedIn' && consentLoaded ? (
            <AppText
              variant="footnote"
              color="text3"
              testID="account-consent-none"
              style={{ marginTop: spacing[6], lineHeight: 18 }}>
              Aucun consentement enregistré pour ce compte.
            </AppText>
          ) : consentLoaded && consentRecord ? (
            <View style={{ marginTop: spacing[6], gap: spacing[2] }}>
              <AppText
                variant="footnote"
                color="text2"
                testID="account-consent-local"
                style={{ lineHeight: 18 }}>
                {`Dernier consentement local (compte déconnecté) : ${consentStatusLabel(consentRecord)}`}
              </AppText>
              <AppText
                variant="footnote"
                color="text3"
                testID="account-consent-local-version"
                style={{ lineHeight: 18 }}>
                {`Version : ${consentRecord.version}`}
              </AppText>
            </View>
          ) : consentLoaded ? (
            <AppText
              variant="footnote"
              color="text3"
              testID="account-consent-none"
              style={{ marginTop: spacing[6], lineHeight: 18 }}>
              Mode local : aucun consentement de compte n’est enregistré.
            </AppText>
          ) : (
            <AppText
              variant="footnote"
              color="text3"
              testID="account-consent-checking"
              style={{ marginTop: spacing[6], lineHeight: 18 }}>
              Vérification du consentement…
            </AppText>
          )}
          <AppText
            variant="footnote"
            color="text2"
            testID="privacy-subprocessors"
            style={{ marginTop: spacing[10], lineHeight: 18 }}>
            {`Sous-traitants : ${SUBPROCESSORS_SUMMARY}`}
          </AppText>
          <Button
            label="Lire la politique de confidentialité"
            variant="soft"
            onPress={() => {
              void handleOpenPrivacy();
            }}
            block
            style={{ marginTop: spacing[14] }}
            testID="privacy-policy-link"
            accessibilityHint="Ouvre la politique publiée ou son contenu dans l’application"
          />
          <Button
            label="Exporter mes données"
            variant="soft"
            onPress={() => setExportVisible(true)}
            block
            style={{ marginTop: spacing[8] }}
            testID="account-export-button"
            accessibilityHint="Prépare un fichier JSON de tes données locales et du compte"
          />
          {consentGranted ? (
            <Button
              label={withdrawing ? 'Retrait…' : 'Retirer mon consentement'}
              variant="quiet"
              onPress={() => setWithdrawDialogVisible(true)}
              disabled={withdrawing || syncBusy || signingOut || deleting}
              block
              style={{ marginTop: spacing[8] }}
              testID="account-consent-withdraw-button"
              accessibilityHint="Enregistre le retrait, déconnecte le compte et suspend la synchronisation"
            />
          ) : null}
          {withdrawError ? (
            <View
              testID="account-consent-withdraw-error"
              style={[
                styles.feedback,
                {
                  marginTop: spacing[12],
                  padding: spacing[12],
                  borderRadius: radii.xl,
                  backgroundColor: colors.dangerSoft,
                },
              ]}>
              <AppText variant="callout" color="danger" style={{ fontWeight: '600' }}>
                {withdrawError}
              </AppText>
            </View>
          ) : null}
        </Surface>

        <ConfirmDialog
          visible={withdrawDialogVisible}
          title="Retirer ton consentement ?"
          description="Le retrait est enregistré et le compte est déconnecté de cet appareil : la synchronisation reste suspendue jusqu’à un nouvel accord. Tes données locales restent sur l’appareil ; pour effacer aussi le compte, utilise « Supprimer mon compte »."
          confirmLabel="Retirer mon consentement"
          cancelLabel="Annuler"
          onCancel={() => setWithdrawDialogVisible(false)}
          onConfirm={() => {
            void handleWithdrawConsent();
          }}
          testID="account-consent-withdraw-confirm"
        />

        <BottomSheet
          visible={privacySheetVisible}
          onClose={() => setPrivacySheetVisible(false)}
          accessibilityLabel="Politique de confidentialité"
          closeLabel="Fermer la politique de confidentialité"
          testID="privacy-policy-sheet">
          <PrivacyPolicyContent />
        </BottomSheet>

        <ExportDataSheet
          visible={exportVisible}
          onClose={() => setExportVisible(false)}
          cloud={cloud}
          signedIn={authState.status === 'signedIn'}
          accountEmail={authState.email}
          consent={consentRecord}
        />

        <AppText
          variant="footnote"
          color="text3"
          align="center"
          style={{
            marginTop: spacing[20],
            paddingHorizontal: spacing[12],
            lineHeight: 18,
          }}>
          Sans compte, l’app reste entièrement utilisable hors ligne.
        </AppText>
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  codeInput: {
    fontSize: 22,
    lineHeight: 26,
    fontWeight: '800',
    letterSpacing: 8,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  feedback: {
    borderWidth: 0,
  },
  badge: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerButton: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
  },
  checkboxBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.45,
  },
  pressed: {
    opacity: 0.82,
  },
});
