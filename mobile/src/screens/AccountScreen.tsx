import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  KeyboardAvoidingView,
  Platform,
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
import { useTheme } from '@/theme';
import { AppText, Button, IconButton, Screen, ScreenHeader, Surface } from '@/ui';

export interface AccountScreenProps {
  onBack?: () => void;
  /** Service injectable pour les tests ; instance partagée par défaut. */
  service?: AuthService;
}

const COOLDOWN_SECONDS = 60;

function announce(message: string): void {
  try {
    if (typeof AccessibilityInfo.announceForAccessibility === 'function') {
      AccessibilityInfo.announceForAccessibility(message);
    }
  } catch {
    // Annonce vocale indisponible dans cet environnement.
  }
}

export function AccountScreen({ onBack, service = defaultAuthService }: AccountScreenProps = {}) {
  const { theme } = useTheme();
  const { colors, radii, spacing } = theme;
  const authState = useAuthState(service);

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
  const emailInputRef = useRef<TextInputInstance>(null);

  const cooldown = cooldownUntil > nowMs ? Math.ceil((cooldownUntil - nowMs) / 1000) : 0;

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

        {authState.status === 'signedIn' ? (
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
              Synchronisation, partage de programme et coach IA : bientôt disponible. En attendant,
              tes données restent sur cet appareil et la connexion ne les modifie pas.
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
          </Surface>
        ) : null}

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
});
