import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo, Share, StyleSheet, View } from 'react-native';

import type { ResolvedProgram } from '@/domain';
import { formatLegalDate } from '@/legal';
import {
  SHARE_ERRORS,
  shareService,
  shareStatusLabel,
  type ShareAccessState,
  type ShareLink,
  type ShareService,
  type ShareSummary,
} from '@/share';
import { useTheme } from '@/theme';
import { AppText, BottomSheet, Button, ConfirmDialog, Surface } from '@/ui';

export type ShareMessageFn = (message: string) => Promise<unknown>;

export interface ShareProgramSheetProps {
  visible: boolean;
  onClose: () => void;
  program: ResolvedProgram;
  /** Service injectable pour les tests ; instance partagée par défaut. */
  service?: ShareService;
  /** Ouvre l'écran Compte (connexion / consentement). */
  onOpenAccount?: () => void;
  /** Feuille de partage système injectable pour les tests. */
  shareFn?: ShareMessageFn;
  now?: () => number;
}

type GateState =
  | { status: 'loading' }
  | { status: 'allowed' }
  | { status: 'denied'; reason: Extract<ShareAccessState, { allowed: false }>['reason'] };

function announce(message: string): void {
  try {
    if (typeof AccessibilityInfo.announceForAccessibility === 'function') {
      AccessibilityInfo.announceForAccessibility(message);
    }
  } catch {
    // Annonce vocale indisponible dans cet environnement.
  }
}

function formatIsoDate(value: string | null): string {
  if (!value) return 'Sans expiration';
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? formatLegalDate(timestamp) : '—';
}

function defaultShareMessage(message: string): Promise<unknown> {
  return Share.share({ message });
}

/**
 * Feuille « Partager ce programme » (P4.1b + P4.3) : création d'un lien vers un
 * instantané (compte connecté + consentement valide requis, sinon invitation),
 * ouverture de la feuille système, copie du lien/code, liste des liens émis
 * pour ce programme avec état et révocation confirmée. La révocation retire le
 * lien et bloque les nouveaux imports ; les copies déjà importées restent
 * utilisables (rappel explicite dans l'UI).
 */
export function ShareProgramSheet({
  visible,
  onClose,
  program,
  service,
  onOpenAccount,
  shareFn,
  now = Date.now,
}: ShareProgramSheetProps) {
  const { theme } = useTheme();
  const { colors, spacing } = theme;
  const activeService = service ?? shareService;
  const [gate, setGate] = useState<GateState>({ status: 'loading' });
  const [canManage, setCanManage] = useState(false);
  const [shares, setShares] = useState<ShareSummary[]>([]);
  const [loadingShares, setLoadingShares] = useState(false);
  const [sharesError, setSharesError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [created, setCreated] = useState<ShareLink | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<ShareSummary | null>(null);
  const [revoking, setRevoking] = useState(false);

  const refreshShares = useCallback(async () => {
    setLoadingShares(true);
    setSharesError(null);
    try {
      const result = await activeService.listProgramShares(program.id);
      if (result.ok) {
        setShares(result.shares);
      } else {
        setShares([]);
        setSharesError(result.error);
      }
    } catch {
      setShares([]);
      setSharesError(SHARE_ERRORS.listFailed);
    } finally {
      setLoadingShares(false);
    }
  }, [activeService, program.id]);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    void (async () => {
      await Promise.resolve();
      if (!active) return;
      setGate({ status: 'loading' });
      setCanManage(false);
      setShares([]);
      setSharesError(null);
      setLoadingShares(false);
      setCreating(false);
      setCreateError(null);
      setCreated(null);
      setNotice(null);
      setCopyStatus(null);
      setRevokeTarget(null);
      setRevoking(false);
      try {
        const access = await activeService.getAccessState();
        if (!active) return;
        if (!access.allowed) {
          setGate({ status: 'denied', reason: access.reason });
          if (access.reason === 'consent_required') {
            // La gestion (liste/révocation) reste accessible sans consentement courant.
            setCanManage(true);
            await refreshShares();
          }
          return;
        }
        setGate({ status: 'allowed' });
        setCanManage(true);
        await refreshShares();
      } catch {
        if (active) {
          setGate({ status: 'denied', reason: 'not_configured' });
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [visible, activeService, refreshShares]);

  const triggerSystemShare = async (message: string) => {
    try {
      await (shareFn ?? defaultShareMessage)(message);
    } catch {
      setCopyStatus('Feuille de partage indisponible : copie le lien ou le code manuellement.');
    }
  };

  const handleCreate = async () => {
    if (creating) return;
    setCreating(true);
    setCreateError(null);
    setNotice(null);
    setCopyStatus(null);
    let result;
    try {
      result = await activeService.createShare(program);
    } catch {
      setCreating(false);
      setCreateError(SHARE_ERRORS.createFailed);
      return;
    }
    setCreating(false);
    if (!result.ok) {
      if (result.code === 'consent_required' || result.code === 'not_signed_in') {
        setGate({
          status: 'denied',
          reason: result.code === 'not_signed_in' ? 'not_signed_in' : 'consent_required',
        });
        if (result.code === 'consent_required') setCanManage(true);
        return;
      }
      setCreateError(result.error);
      return;
    }
    const share = result.share;
    setCreated(share);
    setShares((current) => [
      {
        id: share.id,
        programKey: program.id,
        programName: share.programName,
        createdAt: share.createdAt,
        expiresAt: share.expiresAt,
        revokedAt: null,
        status: 'active',
      },
      ...current.filter((item) => item.id !== share.id),
    ]);
    await triggerSystemShare(share.message);
  };

  const copyValue = async (value: string, successMessage: string, failMessage: string) => {
    setCopyStatus(null);
    try {
      await Clipboard.setStringAsync(value);
      setCopyStatus(successMessage);
      announce(successMessage);
    } catch {
      setCopyStatus(failMessage);
    }
  };

  const handleCopyLink = () => {
    if (!created) return Promise.resolve();
    return copyValue(
      created.link,
      'Lien copié dans le presse-papiers.',
      'Impossible de copier automatiquement. Sélectionne le lien pour le copier.'
    );
  };

  const handleCopyCode = () => {
    if (!created) return Promise.resolve();
    return copyValue(
      created.code,
      'Code copié dans le presse-papiers.',
      'Impossible de copier automatiquement. Sélectionne le code pour le copier.'
    );
  };

  const handleRevokeConfirm = async () => {
    if (!revokeTarget || revoking) return;
    const target = revokeTarget;
    setRevoking(true);
    let result;
    try {
      result = await activeService.revokeShare(target.id);
    } catch {
      setRevoking(false);
      setRevokeTarget(null);
      setSharesError(SHARE_ERRORS.revokeFailed);
      return;
    }
    setRevoking(false);
    setRevokeTarget(null);
    if (!result.ok) {
      setSharesError(result.error);
      return;
    }
    const revokedAt = new Date(now()).toISOString();
    setShares((current) =>
      current.map((item) =>
        item.id === target.id ? { ...item, status: 'revoked', revokedAt } : item
      )
    );
    setSharesError(null);
    const message = 'Lien révoqué. Les copies déjà importées restent utilisables.';
    setNotice(message);
    announce(message);
  };

  const gateMessage =
    gate.status === 'denied'
      ? gate.reason === 'not_signed_in'
        ? 'Connecte-toi à ton compte pour partager un programme et gérer tes liens.'
        : gate.reason === 'consent_required'
          ? SHARE_ERRORS.consentRequired
          : SHARE_ERRORS.unconfigured
      : null;

  return (
    <>
      <BottomSheet
        visible={visible}
        onClose={onClose}
        accessibilityLabel="Partager ce programme"
        closeLabel="Fermer les partages"
        testID="share-program-sheet">
        <View style={{ gap: spacing[14] }}>
          <View>
            <AppText variant="title" accessibilityRole="header">
              Partager « {program.name} »
            </AppText>
            <AppText
              variant="callout"
              color="text2"
              style={{ marginTop: spacing[6], lineHeight: 20 }}>
              Crée un lien vers un instantané figé de ce programme. Le destinataire l’importe en
              copie dans ses programmes ; aucune donnée personnelle n’est incluse dans le lien.
            </AppText>
          </View>

          {gate.status === 'loading' ? (
            <Surface padding={16} radius="3xl" testID="share-gate-loading">
              <AppText variant="callout" color="text2">
                Vérification du compte…
              </AppText>
            </Surface>
          ) : null}

          {gate.status === 'denied' ? (
            <Surface
              padding={16}
              radius="3xl"
              testID="share-gate-message"
              style={{ gap: spacing[10] }}>
              <AppText variant="callout" color="text2" style={{ lineHeight: 20 }}>
                {gateMessage}
              </AppText>
              {gate.reason !== 'not_configured' && onOpenAccount ? (
                <Button
                  label="Ouvrir Compte"
                  variant="soft"
                  onPress={onOpenAccount}
                  block
                  testID="share-open-account-button"
                />
              ) : null}
            </Surface>
          ) : null}

          {gate.status === 'allowed' ? (
            <>
              <Button
                label={creating ? 'Création du lien…' : 'Créer un lien de partage'}
                onPress={() => {
                  void handleCreate();
                }}
                disabled={creating}
                accessibilityHint="Crée un lien vers un instantané de ce programme et ouvre la feuille de partage"
                block
                testID="create-share-button"
              />

              {createError ? (
                <Surface padding={12} radius="xl" tone="muted" testID="share-create-error">
                  <AppText variant="callout" color="danger" style={{ fontWeight: '600' }}>
                    {createError}
                  </AppText>
                </Surface>
              ) : null}

              {created ? (
                <Surface
                  padding={16}
                  radius="3xl"
                  testID="share-created"
                  style={{ gap: spacing[8] }}>
                  <AppText variant="eyebrow" color="text3">
                    Lien de partage créé
                  </AppText>
                  <AppText
                    variant="callout"
                    selectable
                    testID="share-created-link"
                    style={{ fontSize: 14, lineHeight: 20 }}>
                    {created.link}
                  </AppText>
                  <AppText
                    variant="title"
                    selectable
                    testID="share-created-code"
                    style={{ fontSize: 20, letterSpacing: 1 }}>
                    {created.code}
                  </AppText>
                  <AppText variant="footnote" color="text3">
                    {created.expiresAt
                      ? `Expire le ${formatIsoDate(created.expiresAt)}`
                      : 'Sans expiration'}
                  </AppText>
                  <AppText variant="footnote" color="text3" style={{ lineHeight: 18 }}>
                    Le lien n’est affiché qu’une seule fois (il n’est jamais stocké en clair) :
                    copie-le ou partage-le maintenant.
                  </AppText>
                  <View style={{ gap: spacing[8] }}>
                    <Button
                      label="Partager"
                      variant="soft"
                      onPress={() => {
                        void triggerSystemShare(created.message);
                      }}
                      block
                      testID="share-created-share-button"
                    />
                    <Button
                      label="Copier le lien"
                      variant="soft"
                      onPress={() => {
                        void handleCopyLink();
                      }}
                      block
                      testID="copy-share-link-button"
                    />
                    <Button
                      label="Copier le code"
                      variant="soft"
                      onPress={() => {
                        void handleCopyCode();
                      }}
                      block
                      testID="copy-share-code-button"
                    />
                    {copyStatus ? (
                      <AppText variant="footnote" color="text2" testID="share-copy-status">
                        {copyStatus}
                      </AppText>
                    ) : null}
                  </View>
                </Surface>
              ) : null}
            </>
          ) : null}

          {notice ? (
            <Surface padding={12} radius="xl" tone="muted" testID="share-notice">
              <AppText variant="callout" color="text2" style={{ lineHeight: 19 }}>
                {notice}
              </AppText>
            </Surface>
          ) : null}

          {canManage ? (
            <View style={{ gap: spacing[8] }}>
              <AppText
                variant="bodyStrong"
                accessibilityRole="header"
                style={{ fontSize: 16, fontWeight: '700' }}>
                Liens émis pour ce programme
              </AppText>
              <AppText variant="footnote" color="text3" style={{ lineHeight: 18 }}>
                Révoquer un lien retire le lien et empêche les nouveaux imports. Les copies déjà
                importées restent utilisables.
              </AppText>

              {loadingShares ? (
                <Surface padding={14} radius="2xl" tone="muted" testID="share-list-loading">
                  <AppText variant="callout" color="text2">
                    Chargement des partages…
                  </AppText>
                </Surface>
              ) : null}

              {sharesError ? (
                <Surface
                  padding={12}
                  radius="xl"
                  tone="muted"
                  testID="share-list-error"
                  style={{ gap: spacing[8] }}>
                  <AppText variant="callout" color="danger" style={{ fontWeight: '600' }}>
                    {sharesError}
                  </AppText>
                  <Button
                    label="Réessayer"
                    variant="soft"
                    onPress={() => {
                      void refreshShares();
                    }}
                    block
                    testID="share-list-retry-button"
                  />
                </Surface>
              ) : null}

              {!loadingShares && !sharesError && shares.length === 0 ? (
                <Surface padding={14} radius="2xl" tone="muted" testID="share-list-empty">
                  <AppText variant="footnote" color="text3" style={{ lineHeight: 18 }}>
                    Aucun lien partagé pour ce programme.
                  </AppText>
                </Surface>
              ) : null}

              {shares.map((share) => (
                <Surface
                  key={share.id}
                  padding={14}
                  radius="2xl"
                  testID={`share-item-${share.id}`}
                  style={{ gap: spacing[8] }}>
                  <View style={styles.itemTop}>
                    <AppText variant="callout" style={{ fontWeight: '700', flex: 1 }}>
                      {share.programName}
                    </AppText>
                    <View
                      style={[
                        styles.badge,
                        {
                          backgroundColor: colors.surface2,
                          borderColor: theme.highContrast ? colors.lineStrong : colors.line,
                        },
                      ]}>
                      <AppText
                        variant="chip"
                        color={share.status === 'active' ? 'text2' : 'text3'}
                        testID={`share-status-${share.id}`}>
                        {shareStatusLabel(share.status)}
                      </AppText>
                    </View>
                  </View>
                  <AppText variant="footnote" color="text3">
                    {`Créé le ${formatIsoDate(share.createdAt)} · ${
                      share.expiresAt
                        ? `expire le ${formatIsoDate(share.expiresAt)}`
                        : 'sans expiration'
                    }`}
                  </AppText>
                  {share.status === 'active' ? (
                    <Button
                      label="Révoquer"
                      variant="soft"
                      onPress={() => setRevokeTarget(share)}
                      accessibilityLabel={`Révoquer le lien du ${formatIsoDate(share.createdAt)}`}
                      accessibilityHint="Ouvre une confirmation avant de révoquer ce lien"
                      testID={`revoke-share-${share.id}`}
                    />
                  ) : null}
                </Surface>
              ))}
            </View>
          ) : null}

          <Button
            label="Fermer"
            variant="quiet"
            onPress={onClose}
            block
            testID="share-close-button"
          />
        </View>
      </BottomSheet>

      <ConfirmDialog
        visible={revokeTarget !== null}
        title="Révoquer ce lien de partage ?"
        description="Le lien ne permettra plus aucun nouvel import. Les copies déjà importées restent utilisables."
        confirmLabel={revoking ? 'Révocation…' : 'Révoquer'}
        cancelLabel="Annuler"
        onCancel={() => {
          if (!revoking) setRevokeTarget(null);
        }}
        onConfirm={() => {
          void handleRevokeConfirm();
        }}
        testID="revoke-share-dialog"
      />
    </>
  );
}

const styles = StyleSheet.create({
  itemTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  badge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
});
