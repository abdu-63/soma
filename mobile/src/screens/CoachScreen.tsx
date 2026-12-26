import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  AccessibilityInfo,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { authService as defaultAuthService, useAuthState, type AuthService } from '@/auth';
import {
  COACH_DAILY_MESSAGE_LIMIT,
  COACH_MAX_MESSAGE_LENGTH,
  CoachService,
  buildCoachContext,
  proposalToSessionDraft,
  resolveCoachProposal,
  type CoachAccessState,
  type CoachConversationRow,
  type CoachErrorKind,
  type CoachMessage,
  type CoachQuota,
  type CoachSessionProposal,
} from '@/coach';
import { findCatalogExercise } from '@/domain';
import type { SessionSaveInput } from '@/domain';
import { formatLegalDate } from '@/legal';
import { useTheme } from '@/theme';
import { AppText, Button, ConfirmDialog, IconButton, Screen, ScreenHeader, Surface } from '@/ui';

import { useAppState } from './appState';

export interface CoachScreenProps {
  onBack?: () => void;
  /** Ouvre l'écran Compte (connexion ou consentement). */
  onOpenAccount?: () => void;
  /** Repli vers la création manuelle de séance (programmes). */
  onOpenManualCreate?: () => void;
  /** Ouvre le créateur de séance prérempli (aucune sauvegarde automatique). */
  onOpenCreator?: (payload: { programId: string; draft: SessionSaveInput }) => void;
  /** Service injectable pour les tests ; instance partagée par défaut. */
  service?: CoachService;
  /** Service d'authentification injectable pour les tests. */
  auth?: AuthService;
}

interface CoachErrorBanner {
  message: string;
  kind: CoachErrorKind | 'history';
  canCreateManually: boolean;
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

function formatConversationDate(iso: string): string {
  const timestamp = Date.parse(iso);
  return Number.isFinite(timestamp) ? formatLegalDate(timestamp) : '—';
}

function quotaLabel(quota: CoachQuota | null): string | null {
  if (!quota) return null;
  const plural = quota.remaining > 1 ? 's' : '';
  return `${quota.remaining} message${plural} restant${plural} aujourd’hui`;
}

function ProposalPreview({
  messageId,
  proposal,
  programs,
  targetProgramId,
  onSelectProgram,
  onOpenCreator,
  onOpenPrograms,
}: {
  messageId: string;
  proposal: CoachSessionProposal;
  programs: readonly { id: string; name: string }[];
  targetProgramId: string | null;
  onSelectProgram: (programId: string) => void;
  onOpenCreator: (proposal: CoachSessionProposal) => void;
  onOpenPrograms?: () => void;
}) {
  const { theme, accessibility } = useTheme();
  const { colors, spacing, radii } = theme;
  return (
    <Surface
      tone="muted"
      padding={14}
      radius="3xl"
      testID={`coach-proposal-${messageId}`}
      style={{ marginTop: spacing[8], gap: spacing[8] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Ionicons name="sparkles-outline" size={16} color={colors.accentInk} accessible={false} />
        <AppText variant="callout" color="accentInk" style={{ fontWeight: '700', flex: 1 }}>
          {`Proposition de séance · ${proposal.name}`}
        </AppText>
      </View>
      <View style={{ gap: spacing[4] }}>
        {proposal.exercises.map((exercise) => {
          const catalogExercise = findCatalogExercise(exercise.exerciseId);
          const name = catalogExercise?.name ?? exercise.exerciseId;
          return (
            <AppText
              key={exercise.exerciseId}
              variant="footnote"
              color="text2"
              testID={`coach-proposal-exercise-${exercise.exerciseId}`}>
              {`${name} · ${exercise.sets} × ${exercise.reps} · repos ${exercise.rest} s`}
            </AppText>
          );
        })}
      </View>
      <AppText variant="footnote" color="text3" style={{ lineHeight: 18 }}>
        Rien n’est enregistré automatiquement : tu vérifies et valides la séance dans le créateur.
      </AppText>
      {programs.length > 1 ? (
        <View style={{ gap: spacing[4] }}>
          <AppText variant="footnote" color="text2" style={{ fontWeight: '600' }}>
            Programme cible
          </AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing[6] }}>
            {programs.map((program) => {
              const selected = program.id === targetProgramId;
              return (
                <Pressable
                  key={program.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Programme ${program.name}`}
                  accessibilityState={{ selected }}
                  onPress={() => onSelectProgram(program.id)}
                  testID={`coach-target-program-${program.id}`}
                  style={({ pressed }) => [
                    styles.programChip,
                    {
                      minHeight: 44,
                      borderRadius: radii.pill,
                      paddingHorizontal: spacing[12],
                      backgroundColor: selected ? colors.accentFill : colors.surface,
                      borderColor: selected ? colors.accentFill : colors.lineStrong,
                    },
                    pressed && !accessibility.reduceMotion ? styles.pressed : null,
                  ]}>
                  <AppText
                    variant="footnote"
                    color={selected ? 'accentContrast' : 'text'}
                    style={{ fontWeight: '700' }}>
                    {program.name}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}
      {programs.length > 0 ? (
        <Button
          label="Ouvrir dans le créateur"
          variant="primary"
          block
          onPress={() => onOpenCreator(proposal)}
          accessibilityHint="Préremplit une nouvelle séance dans le créateur, sans l’enregistrer"
          testID={`coach-open-creator-${messageId}`}
        />
      ) : (
        <>
          <AppText variant="footnote" color="text2" style={{ lineHeight: 18 }}>
            Crée d’abord un programme personnalisé pour y ajouter cette séance.
          </AppText>
          {onOpenPrograms ? (
            <Button
              label="Ouvrir mes programmes"
              variant="soft"
              block
              onPress={onOpenPrograms}
              testID={`coach-open-programs-${messageId}`}
            />
          ) : null}
        </>
      )}
    </Surface>
  );
}

/**
 * Écran Chat du coach IA (P5.2a/P5.2b/P5.3/P5.4) : porte compte + consentement,
 * avertissement santé/AI Act, quota quotidien, historique serveur, envoi via
 * Edge Function et préremplissage du créateur (jamais de sauvegarde automatique).
 */
export function CoachScreen({
  onBack,
  onOpenAccount,
  onOpenManualCreate,
  onOpenCreator,
  service,
  auth,
}: CoachScreenProps = {}) {
  const { theme, accessibility } = useTheme();
  const { colors, spacing, radii } = theme;
  const activeService = service ?? defaultCoachServiceInstance;
  const authState = useAuthState(auth ?? defaultAuthService);
  const state = useAppState();
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const [access, setAccess] = useState<CoachAccessState>('loading');
  const [conversations, setConversations] = useState<CoachConversationRow[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<CoachMessage[]>([]);
  const [input, setInput] = useState('');
  const [pending, setPending] = useState(false);
  const [loadingConversation, setLoadingConversation] = useState(false);
  const [quota, setQuota] = useState<CoachQuota | null>(null);
  const [error, setError] = useState<CoachErrorBanner | null>(null);
  const [clearDialogOpen, setClearDialogOpen] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(null);
  const requestSeqRef = useRef(0);
  const pendingRef = useRef(false);
  const targetProgramId = state.programs.some((program) => program.id === selectedTargetId)
    ? selectedTargetId
    : (state.programs[0]?.id ?? null);

  useEffect(() => {
    let active = true;
    requestSeqRef.current += 1;
    const seq = requestSeqRef.current;
    void (async () => {
      // Laisse le rendu se terminer avant de réinitialiser l'état local.
      await Promise.resolve();
      if (!active || seq !== requestSeqRef.current) return;
      setError(null);
      setPending(false);
      pendingRef.current = false;
      setMessages([]);
      setActiveConversationId(null);
      setHistoryOpen(false);
      setHistoryLoading(false);
      setLoadingConversation(false);
      setClearDialogOpen(false);
      setDeleteTargetId(null);
      setDeletingId(null);
      setConversations([]);
      setQuota(null);

      if (authState.status === 'loading') {
        setAccess('loading');
        return;
      }
      if (authState.status === 'unconfigured') {
        setAccess('unconfigured');
        return;
      }
      if (authState.status === 'signedOut') {
        setAccess('signed_out');
        return;
      }

      setAccess('loading');
      const nextAccess = await activeService.getAccessState();
      if (!active || seq !== requestSeqRef.current) return;
      setAccess(nextAccess);
      if (nextAccess !== 'ready') return;
      setHistoryLoading(true);
      const [conversationResult, quotaResult] = await Promise.all([
        activeService.loadConversations(),
        activeService.loadTodayQuota(),
      ]);
      if (!active || seq !== requestSeqRef.current) return;
      setHistoryLoading(false);
      setQuota(quotaResult);
      if (conversationResult.ok) setConversations(conversationResult.conversations);
      else {
        setError({ message: conversationResult.error, kind: 'history', canCreateManually: false });
      }
    })();
    return () => {
      active = false;
    };
  }, [authState.status, authState.email, activeService]);

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        scrollRef.current?.scrollToEnd({ animated: !accessibility.reduceMotion });
      } catch {
        // Défilement indisponible dans cet environnement.
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [messages, pending, accessibility.reduceMotion]);

  const resetConversation = () => {
    requestSeqRef.current += 1;
    setActiveConversationId(null);
    setMessages([]);
    setError(null);
    setHistoryOpen(false);
    setPending(false);
    pendingRef.current = false;
  };

  const handleSend = async () => {
    if (pendingRef.current || access !== 'ready') return;
    const text = input.trim();
    if (text.length === 0) return;
    const seq = requestSeqRef.current;
    let effectiveQuota = quota;
    if (effectiveQuota && effectiveQuota.date !== activeService.getTodayDate()) {
      const refreshed = await activeService.loadTodayQuota();
      if (seq !== requestSeqRef.current) return;
      effectiveQuota = refreshed;
      setQuota(refreshed);
    }
    if (effectiveQuota && effectiveQuota.remaining <= 0) {
      setError({
        message: `Quota quotidien atteint (${COACH_DAILY_MESSAGE_LIMIT} messages par jour). Réessaie demain ou crée ta séance manuellement.`,
        kind: 'quota_exceeded',
        canCreateManually: true,
      });
      return;
    }
    pendingRef.current = true;
    setPending(true);
    setError(null);
    const previousConversationId = activeConversationId;
    const optimisticId = `local-${Date.now()}`;
    const optimistic: CoachMessage = {
      id: optimisticId,
      role: 'user',
      content: text,
      createdAt: new Date().toISOString(),
      metadata: {},
    };
    setMessages((current) => [...current, optimistic]);
    setInput('');

    const context = buildCoachContext(state);
    const result = await activeService.sendMessage({
      conversationId: activeConversationId,
      message: text,
      context,
    });
    if (seq !== requestSeqRef.current) return;
    pendingRef.current = false;
    setPending(false);
    if (!result.ok) {
      setMessages((current) => current.filter((message) => message.id !== optimisticId));
      setInput(text);
      if (result.quota) setQuota(result.quota);
      if (result.kind === 'conversation_not_found') {
        setActiveConversationId(null);
        if (previousConversationId) {
          setConversations((current) =>
            current.filter((item) => item.id !== previousConversationId)
          );
        }
      }
      setError({
        message: result.error,
        kind: result.kind,
        canCreateManually: result.canCreateManually,
      });
      announce(result.error);
      return;
    }
    const response = result.response;
    setMessages((current) => [
      ...current.filter((message) => message.id !== optimisticId),
      response.userMessage,
      response.assistantMessage,
    ]);
    setActiveConversationId(response.conversation.id);
    setQuota(response.quota);
    const summary: CoachConversationRow = {
      id: response.conversation.id,
      title: response.conversation.title,
      createdAt: response.conversation.createdAt,
      updatedAt: response.conversation.updatedAt,
    };
    setConversations((current) => [summary, ...current.filter((item) => item.id !== summary.id)]);
    announce('Réponse du coach reçue.');
  };

  const handleOpenConversation = async (conversationId: string) => {
    if (pendingRef.current || deletingId !== null) return;
    const seq = requestSeqRef.current;
    setLoadingConversation(true);
    setError(null);
    const result = await activeService.loadMessages(conversationId);
    if (seq !== requestSeqRef.current) return;
    setLoadingConversation(false);
    if (!result.ok) {
      setError({ message: result.error, kind: 'history', canCreateManually: false });
      return;
    }
    setActiveConversationId(conversationId);
    setMessages(result.messages);
    setHistoryOpen(false);
  };

  const handleDeleteConversation = async (conversationId: string) => {
    const seq = requestSeqRef.current;
    setDeleteTargetId(null);
    setDeletingId(conversationId);
    const result = await activeService.deleteConversation(conversationId);
    if (seq !== requestSeqRef.current) return;
    setDeletingId(null);
    if (!result.ok) {
      setError({ message: result.error, kind: 'history', canCreateManually: false });
      announce(result.error);
      return;
    }
    setConversations((current) => current.filter((item) => item.id !== conversationId));
    if (activeConversationId === conversationId) {
      setActiveConversationId(null);
      setMessages([]);
    }
    announce('Conversation supprimée.');
  };

  const handleConfirmClearHistory = async () => {
    const seq = requestSeqRef.current;
    setClearDialogOpen(false);
    setDeletingId('all');
    const result = await activeService.clearHistory();
    if (seq !== requestSeqRef.current) return;
    setDeletingId(null);
    if (!result.ok) {
      setError({ message: result.error, kind: 'history', canCreateManually: false });
      announce(result.error);
      return;
    }
    setConversations([]);
    setActiveConversationId(null);
    setMessages([]);
    announce(
      result.deleted > 0
        ? `${result.deleted} conversation${result.deleted > 1 ? 's' : ''} supprimée${
            result.deleted > 1 ? 's' : ''
          }.`
        : 'Aucune conversation à supprimer.'
    );
  };

  const handleOpenCreator = (proposal: CoachSessionProposal) => {
    const target =
      state.programs.find((program) => program.id === targetProgramId) ?? state.programs[0] ?? null;
    if (!target) {
      onOpenManualCreate?.();
      return;
    }
    onOpenCreator?.({ programId: target.id, draft: proposalToSessionDraft(proposal) });
  };

  const remainingLabel = quotaLabel(quota);
  const todayDate = activeService.getTodayDate();
  const quotaIsStale = quota !== null && quota.date !== todayDate;
  const quotaReached = quota !== null && !quotaIsStale && quota.remaining <= 0;
  const sendDisabled = pending || access !== 'ready' || input.trim().length === 0 || quotaReached;

  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: colors.bg }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen testID="screen-coach" scrollRef={scrollRef}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing[8] }}>
          {onBack ? (
            <IconButton
              icon="arrow-back"
              accessibilityLabel="Retour"
              onPress={onBack}
              testID="coach-back-button"
            />
          ) : null}
          <View style={{ flex: 1, minWidth: 0 }}>
            <ScreenHeader eyebrow="Soma" title="Coach IA" icon="chatbubbles-outline" />
          </View>
        </View>

        <Surface
          tone="muted"
          padding={12}
          radius="3xl"
          testID="coach-health-warning"
          style={{ marginTop: spacing[14], gap: spacing[4] }}>
          <AppText variant="footnote" color="text2" style={{ lineHeight: 19 }}>
            Tu discutes avec une IA spécialisée musculation (Groq / NVIDIA NIM). Réponses
            informatives, pas un avis médical. Soma n’est pas un dispositif médical : en cas de
            douleur, blessure ou pathologie, consulte un professionnel de santé.
          </AppText>
        </Surface>

        {access === 'loading' ? (
          <Surface
            padding={18}
            radius="3xl"
            testID="coach-access-loading"
            style={{ marginTop: spacing[14] }}>
            <AppText variant="callout" color="text2">
              Vérification de l’accès au coach…
            </AppText>
          </Surface>
        ) : null}

        {access === 'unconfigured' ? (
          <Surface
            padding={18}
            radius="3xl"
            testID="coach-unconfigured"
            style={{ marginTop: spacing[14], gap: spacing[8] }}>
            <AppText variant="bodyStrong" style={{ fontWeight: '700' }}>
              Coach IA non configuré
            </AppText>
            <AppText variant="footnote" color="text2" style={{ lineHeight: 19 }}>
              La connexion au compte n’est pas configurée sur cet appareil. L’app reste entièrement
              utilisable en local (séances, programmes, historique).
            </AppText>
          </Surface>
        ) : null}

        {access === 'signed_out' ? (
          <Surface
            padding={18}
            radius="3xl"
            testID="coach-signed-out-gate"
            style={{ marginTop: spacing[14], gap: spacing[10] }}>
            <AppText variant="bodyStrong" style={{ fontWeight: '700' }}>
              Connecte-toi pour utiliser le coach IA
            </AppText>
            <AppText variant="footnote" color="text2" style={{ lineHeight: 19 }}>
              Le coach IA est réservé aux comptes connectés avec consentement. Sans compte, l’app
              reste entièrement utilisable en local : séances, programmes, historique et rappels.
            </AppText>
            {onOpenAccount ? (
              <Button
                label="Ouvrir Compte"
                variant="primary"
                block
                onPress={onOpenAccount}
                accessibilityHint="Ouvre l’écran de connexion au compte"
                testID="coach-open-account-button"
              />
            ) : null}
            {onOpenManualCreate ? (
              <Button
                label="Créer ma séance manuellement"
                variant="soft"
                block
                onPress={onOpenManualCreate}
                testID="coach-manual-create-gate"
              />
            ) : null}
          </Surface>
        ) : null}

        {access === 'consent_required' ? (
          <Surface
            padding={18}
            radius="3xl"
            testID="coach-consent-required"
            style={{ marginTop: spacing[14], gap: spacing[10] }}>
            <AppText variant="bodyStrong" style={{ fontWeight: '700' }}>
              Consentement requis
            </AppText>
            <AppText variant="footnote" color="text2" style={{ lineHeight: 19 }}>
              Accepte la politique de confidentialité dans Compte pour utiliser le coach IA. Les
              conversations sont enregistrées dans ton compte et supprimées avec lui.
            </AppText>
            {onOpenAccount ? (
              <Button
                label="Ouvrir Compte"
                variant="primary"
                block
                onPress={onOpenAccount}
                accessibilityHint="Ouvre l’écran Compte pour accepter la politique"
                testID="coach-open-account-button"
              />
            ) : null}
          </Surface>
        ) : null}

        {access === 'ready' ? (
          <View testID="coach-chat" style={{ marginTop: spacing[14], gap: spacing[12] }}>
            <View style={styles.toolbar}>
              <Button
                label="Nouvelle conversation"
                variant="soft"
                onPress={resetConversation}
                disabled={pending}
                testID="coach-new-conversation"
              />
              <Button
                label={`Historique${conversations.length > 0 ? ` (${conversations.length})` : ''}`}
                variant="quiet"
                onPress={() => setHistoryOpen((open) => !open)}
                testID="coach-history-toggle"
              />
            </View>

            {remainingLabel ? (
              <AppText
                variant="footnote"
                color={quotaReached ? 'danger' : 'text3'}
                testID="coach-quota-label">
                {remainingLabel}
              </AppText>
            ) : null}

            {quotaReached ? (
              <Surface
                padding={14}
                radius="3xl"
                testID="coach-quota-reached"
                style={{ gap: spacing[8], borderColor: colors.danger }}>
                <AppText variant="callout" color="danger" style={{ lineHeight: 20 }}>
                  Quota quotidien atteint ({quota.limit} messages par jour). Réessaie demain ou crée
                  ta séance manuellement.
                </AppText>
                {onOpenManualCreate ? (
                  <Button
                    label="Créer ma séance manuellement"
                    variant="soft"
                    block
                    onPress={onOpenManualCreate}
                    testID="coach-manual-create-quota"
                  />
                ) : null}
              </Surface>
            ) : null}

            {historyOpen ? (
              <Surface
                padding={14}
                radius="3xl"
                testID="coach-history-panel"
                style={{ gap: spacing[8] }}>
                <AppText
                  variant="bodyStrong"
                  accessibilityRole="header"
                  style={{ fontWeight: '700' }}>
                  Conversations
                </AppText>
                {historyLoading ? (
                  <AppText variant="footnote" color="text2">
                    Chargement de l’historique…
                  </AppText>
                ) : conversations.length === 0 ? (
                  <AppText variant="footnote" color="text3">
                    Aucune conversation enregistrée.
                  </AppText>
                ) : (
                  <>
                    {conversations.map((conversation) => (
                      <View
                        key={conversation.id}
                        style={[
                          styles.historyRow,
                          { borderTopColor: colors.line, paddingVertical: spacing[8] },
                        ]}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Ouvrir la conversation ${conversation.title}`}
                          accessibilityState={{ disabled: deletingId !== null }}
                          disabled={deletingId !== null}
                          onPress={() => {
                            void handleOpenConversation(conversation.id);
                          }}
                          testID={`coach-conversation-${conversation.id}`}
                          style={({ pressed }) => [
                            styles.historyMain,
                            { borderRadius: radii.md, padding: spacing[6] },
                            pressed && !accessibility.reduceMotion ? styles.pressed : null,
                          ]}>
                          <AppText
                            variant="callout"
                            numberOfLines={1}
                            style={{ fontWeight: '700' }}>
                            {conversation.title}
                          </AppText>
                          <AppText variant="footnote" color="text3">
                            {formatConversationDate(conversation.updatedAt)}
                          </AppText>
                        </Pressable>
                        <IconButton
                          icon="trash-outline"
                          tone="danger"
                          disabled={deletingId !== null}
                          accessibilityLabel={`Supprimer la conversation ${conversation.title}`}
                          onPress={() => setDeleteTargetId(conversation.id)}
                          testID={`coach-delete-conversation-${conversation.id}`}
                        />
                      </View>
                    ))}
                    <Button
                      label="Supprimer tout l’historique"
                      variant="soft"
                      block
                      disabled={deletingId !== null}
                      onPress={() => setClearDialogOpen(true)}
                      testID="coach-clear-history"
                    />
                  </>
                )}
              </Surface>
            ) : null}

            {error ? (
              <Surface
                padding={14}
                radius="3xl"
                testID="coach-error"
                accessibilityLiveRegion="polite"
                style={{ gap: spacing[8], borderColor: colors.danger }}>
                <AppText variant="callout" color="danger" style={{ lineHeight: 20 }}>
                  {error.message}
                </AppText>
                {error.canCreateManually && onOpenManualCreate ? (
                  <Button
                    label="Créer ma séance manuellement"
                    variant="soft"
                    block
                    onPress={onOpenManualCreate}
                    testID="coach-manual-create"
                  />
                ) : null}
                {error.kind === 'consent_required' && onOpenAccount ? (
                  <Button
                    label="Ouvrir Compte"
                    variant="soft"
                    block
                    onPress={onOpenAccount}
                    testID="coach-error-open-account"
                  />
                ) : null}
              </Surface>
            ) : null}

            {loadingConversation ? (
              <AppText variant="footnote" color="text2" testID="coach-conversation-loading">
                Chargement de la conversation…
              </AppText>
            ) : null}

            {messages.length === 0 && !loadingConversation ? (
              <Surface padding={18} radius="3xl" tone="muted" testID="coach-empty-state">
                <AppText variant="callout" color="text2" style={{ lineHeight: 21 }}>
                  Pose une question sur ton programme, ta technique ou ta progression. Tu peux aussi
                  demander une séance : le coach te la proposera, puis tu l’ouvriras dans le
                  créateur pour la valider.
                </AppText>
              </Surface>
            ) : (
              <View style={{ gap: spacing[10] }} testID="coach-messages">
                {messages.map((message) => {
                  const resolved =
                    message.role === 'assistant'
                      ? resolveCoachProposal(message.metadata)
                      : { proposal: null, invalid: false, reason: null };
                  return (
                    <View
                      key={message.id}
                      testID={`coach-message-${message.role}`}
                      style={[
                        styles.messageWrap,
                        message.role === 'user' ? styles.userWrap : styles.assistantWrap,
                      ]}>
                      <Surface
                        tone={message.role === 'user' ? 'muted' : 'default'}
                        padding={14}
                        radius="3xl"
                        style={styles.messageBubble}>
                        <AppText
                          variant="callout"
                          color="text"
                          style={{ lineHeight: 21 }}
                          testID={`coach-message-content-${message.id}`}>
                          {message.content}
                        </AppText>
                        {resolved.proposal ? (
                          <ProposalPreview
                            messageId={message.id}
                            proposal={resolved.proposal}
                            programs={state.programs}
                            targetProgramId={targetProgramId}
                            onSelectProgram={setSelectedTargetId}
                            onOpenCreator={handleOpenCreator}
                            onOpenPrograms={onOpenManualCreate}
                          />
                        ) : null}
                        {resolved.invalid ? (
                          <AppText
                            variant="footnote"
                            color="danger"
                            testID={`coach-proposal-invalid-${message.id}`}
                            style={{ marginTop: spacing[8], lineHeight: 18 }}>
                            {resolved.reason ?? 'Proposition de séance ignorée.'}
                          </AppText>
                        ) : null}
                      </Surface>
                    </View>
                  );
                })}
                {pending ? (
                  <AppText
                    variant="footnote"
                    color="text2"
                    testID="coach-pending"
                    accessibilityLiveRegion="polite">
                    Le coach réfléchit…
                  </AppText>
                ) : null}
              </View>
            )}
          </View>
        ) : null}
      </Screen>

      {access === 'ready' ? (
        <View
          testID="coach-composer"
          style={{
            paddingLeft: Math.max(theme.layout.screenPaddingX, insets.left),
            paddingRight: Math.max(theme.layout.screenPaddingX, insets.right),
            paddingTop: spacing[8],
            paddingBottom: spacing[10] + insets.bottom,
            backgroundColor: colors.bg,
          }}>
          <Surface padding={12} radius="3xl" style={{ gap: spacing[8] }}>
            <TextInput
              value={input}
              onChangeText={setInput}
              multiline
              maxLength={COACH_MAX_MESSAGE_LENGTH}
              editable={!pending}
              placeholder="Pose ta question au coach…"
              placeholderTextColor={colors.text3}
              selectionColor={colors.accent}
              accessibilityLabel="Message au coach IA"
              testID="coach-input"
              style={[
                styles.input,
                {
                  minHeight: 72,
                  maxHeight: 140,
                  borderRadius: radii.lg,
                  backgroundColor: colors.surface2,
                  borderColor: colors.lineStrong,
                  color: colors.text,
                },
              ]}
            />
            <View style={styles.inputFooter}>
              <AppText variant="footnote" color="text3" style={{ flex: 1 }}>
                {`${input.trim().length}/${COACH_MAX_MESSAGE_LENGTH}`}
              </AppText>
              <Button
                label={pending ? 'Envoi…' : 'Envoyer'}
                variant="primary"
                disabled={sendDisabled}
                onPress={() => {
                  void handleSend();
                }}
                accessibilityLabel="Envoyer le message au coach IA"
                testID="coach-send-button"
              />
            </View>
          </Surface>
        </View>
      ) : null}

      <ConfirmDialog
        visible={clearDialogOpen}
        title="Supprimer tout l’historique ?"
        description="Toutes les conversations du coach IA de ce compte et leurs messages seront supprimés définitivement du serveur. Action irréversible."
        confirmLabel="Supprimer l’historique"
        cancelLabel="Annuler"
        onCancel={() => setClearDialogOpen(false)}
        onConfirm={() => {
          void handleConfirmClearHistory();
        }}
        testID="coach-clear-history-dialog"
      />

      <ConfirmDialog
        visible={deleteTargetId !== null}
        title="Supprimer cette conversation ?"
        description="La conversation et ses messages seront supprimés définitivement du serveur. Action irréversible."
        confirmLabel="Supprimer la conversation"
        cancelLabel="Annuler"
        onCancel={() => setDeleteTargetId(null)}
        onConfirm={() => {
          if (deleteTargetId) void handleDeleteConversation(deleteTargetId);
        }}
        testID="coach-delete-dialog"
      />
    </KeyboardAvoidingView>
  );
}

const defaultCoachServiceInstance: CoachService = new CoachService();

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  toolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderTopWidth: 1,
  },
  historyMain: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    justifyContent: 'center',
    gap: 2,
  },
  messageWrap: {
    width: '100%',
  },
  userWrap: {
    alignItems: 'flex-end',
  },
  assistantWrap: {
    alignItems: 'flex-start',
  },
  messageBubble: {
    maxWidth: '92%',
  },
  input: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    textAlignVertical: 'top',
  },
  inputFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  programChip: {
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.75,
  },
});
