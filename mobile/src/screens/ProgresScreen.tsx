import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import type { ComponentProps, ReactNode } from 'react';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import {
  authService as defaultAuthService,
  authStatusLabel,
  useAuthState,
  type AuthService,
} from '@/auth';
import { fmtDuration, logSessionHistoryLabel } from '@/domain';
import { PRIVACY_POLICY_LABEL } from '@/legal';
import type { AppState } from '@/domain';
import { screenAwakeStatusLabel, useScreenAwakeStatus } from '@/feedback';
import { showToast, useToastMessage } from '@/player/notices';
import { syncEngine as defaultSyncEngine, type SyncEngine } from '@/sync';
import type { PwaExportSummary } from '@/transfer/parsePwaExport';
import { useTheme, type ThemePreference } from '@/theme';
import {
  AppText,
  ConfirmDialog,
  CreditText,
  ProgressRing,
  Screen,
  ScreenHeader,
  Surface,
  Switch,
  ThemeSwitcher,
  Toast,
} from '@/ui';

import { clearAllData, setSoundEnabled, setThemePreference, useAppState } from './appState';
import { ImportDataSheet } from './ImportDataSheet';
import { RemindersSection } from './RemindersSection';
import {
  PROGRESS_TIPS,
  WEEK_GOAL,
  formatDayLabel,
  formatDurationStat,
  globalStats,
  historyMeta,
  latestHistory,
  weekMessage,
  weekStats,
  type TextPart,
} from './progressData';

type IconName = ComponentProps<typeof Ionicons>['name'];

function SectionHead({ title, count }: { title: string; count?: string }) {
  const { theme } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        gap: 4,
        marginTop: theme.spacing[26],
        marginHorizontal: theme.spacing[4],
        marginBottom: theme.spacing[10],
      }}>
      <AppText
        variant="title"
        accessibilityRole="header"
        style={{ fontSize: 22, lineHeight: 25, letterSpacing: -0.6 }}>
        {title}
      </AppText>
      {count ? (
        <AppText variant="footnote" color="text3">
          {count}
        </AppText>
      ) : null}
    </View>
  );
}

function StatTile({
  label,
  value,
  unit,
  testID,
}: {
  label: string;
  value: string;
  unit?: string;
  testID?: string;
}) {
  return (
    <Surface
      padding={14}
      radius="3xl"
      style={styles.stat}
      testID={testID}
      accessible
      accessibilityLabel={`${label} : ${value}${unit ? ` ${unit}` : ''}`}>
      <View style={styles.statValueRow}>
        <AppText
          variant="statValue"
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
          maxFontSizeMultiplier={1.4}
          style={styles.statValue}
          accessible={false}>
          {value}
        </AppText>
        {unit ? (
          <AppText
            variant="footnote"
            color="text2"
            style={{ fontSize: 15, fontWeight: '600' }}
            accessible={false}>
            {` ${unit}`}
          </AppText>
        ) : null}
      </View>
      <AppText
        variant="eyebrow"
        color="text3"
        style={{ marginTop: 5, fontSize: 10, letterSpacing: 0.75 }}
        accessible={false}>
        {label}
      </AppText>
    </Surface>
  );
}

function RichText({ parts }: { parts: readonly TextPart[] }) {
  return (
    <>
      {parts.map((part, index) =>
        part.strong ? (
          <AppText key={index} variant="callout" color="text" style={{ fontWeight: '700' }}>
            {part.text}
          </AppText>
        ) : (
          <AppText key={index} variant="callout" color="text2">
            {part.text}
          </AppText>
        )
      )}
    </>
  );
}

function SettingLabel({
  icon,
  title,
  subtitle,
  subtitleTestID,
}: {
  icon: IconName;
  title: string;
  subtitle: string;
  subtitleTestID?: string;
}) {
  const { theme } = useTheme();
  const { colors } = theme;
  return (
    <View style={styles.settingLabel}>
      <View
        accessible={false}
        style={[styles.settingIcon, { backgroundColor: colors.surface2, borderRadius: 19 }]}>
        <Ionicons name={icon} size={18} color={colors.text2} accessible={false} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <AppText variant="bodyStrong" style={{ fontSize: 15, fontWeight: '700' }}>
          {title}
        </AppText>
        <AppText
          variant="footnote"
          color="text3"
          testID={subtitleTestID}
          style={{ marginTop: 1, lineHeight: 17 }}>
          {subtitle}
        </AppText>
      </View>
    </View>
  );
}

function SectionCard({ children, testID }: { children: ReactNode; testID?: string }) {
  return (
    <Surface padding={0} radius="3xl" style={styles.groupCard} testID={testID}>
      {children}
    </Surface>
  );
}

export interface ProgresScreenProps {
  onOpenAccount?: () => void;
  onOpenPrivacy?: () => void;
  /** Ouvre l'écran du coach IA (`/coach`, compte connecté + consentement). */
  onOpenCoach?: () => void;
  /** Service injectable pour les tests ; instance partagée par défaut. */
  auth?: AuthService;
  /** Moteur de synchronisation injectable pour les tests ; instance partagée par défaut. */
  sync?: SyncEngine;
}

export function ProgresScreen({
  onOpenAccount,
  onOpenPrivacy,
  onOpenCoach,
  auth,
  sync = defaultSyncEngine,
}: ProgresScreenProps = {}) {
  const { theme, setPreference, accessibility } = useTheme();
  const { colors, radii, spacing } = theme;
  const state = useAppState();
  const authState = useAuthState(auth ?? defaultAuthService);
  const screenAwakeStatus = useScreenAwakeStatus();
  const toastMessage = useToastMessage();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const week = weekStats(state.history);
  const weekMessageParts = weekMessage(week.weekDone, state.history.length > 0);
  const stats = globalStats(state.history);
  const durationStat = formatDurationStat(stats.totalDurationSec, stats.totalSessions);
  const history = latestHistory(state.history);
  const historyCount = stats.totalSessions
    ? `${stats.totalSessions} séance${stats.totalSessions > 1 ? 's' : ''}`
    : '';
  const hasData = state.history.length > 0 || state.active !== null;
  const appVersion = Constants.expoConfig?.version ?? '0.1.0';
  const accountStatus = authStatusLabel(authState);
  const accountHint =
    authState.status === 'signedIn'
      ? 'Ouvre l’écran Compte pour gérer ta connexion'
      : 'Ouvre l’écran de connexion au compte';

  const handleThemeChange = (next: ThemePreference) => {
    setThemePreference(next);
    setPreference(next);
  };

  const handleImported = (imported: AppState, summary: PwaExportSummary) => {
    setPreference(imported.settings.theme);
    const count = summary.sessions;
    showToast(
      count > 0
        ? `${count} séance${count > 1 ? 's' : ''} importée${count > 1 ? 's' : ''}`
        : 'Données importées'
    );
  };

  const handleConfirmClear = () => {
    setConfirmOpen(false);
    sync
      .runLocalOnlyReset(() => clearAllData())
      .then(() => {
        showToast('Données de l’appareil effacées');
      })
      .catch(() => {
        showToast('Effacement impossible');
      });
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <Screen testID="screen-progres">
        <ScreenHeader eyebrow="Soma" title="Progrès" icon="stats-chart-outline" />

        <Surface padding={14} radius="3xl" style={{ marginTop: spacing[20] }}>
          <View
            accessible={false}
            accessibilityRole="list"
            accessibilityLabel="Jours de la semaine"
            style={[styles.weekDays, { gap: spacing[6] }]}>
            {week.days.map((day) => {
              const dotBackground = day.isDone ? colors.accentFill : 'transparent';
              const dotBorder = day.isDone
                ? colors.accentFill
                : day.isToday
                  ? colors.accent
                  : colors.text3;
              const dotText = day.isDone
                ? colors.accentContrast
                : day.isFuture
                  ? colors.text3
                  : colors.text;

              return (
                <View
                  key={day.name}
                  accessible
                  accessibilityRole="listitem"
                  accessibilityLabel={`${day.name} ${day.dayOfMonth}${day.accessibilityState}`}
                  style={styles.day}>
                  <AppText
                    variant="eyebrow"
                    color="text3"
                    accessible={false}
                    style={{ fontSize: 10, letterSpacing: 0.7 }}>
                    {day.letter}
                  </AppText>
                  <View
                    accessible={false}
                    style={[
                      styles.dayDot,
                      {
                        backgroundColor: dotBackground,
                        borderColor: dotBorder,
                      },
                    ]}>
                    <AppText
                      variant="footnote"
                      accessible={false}
                      style={{
                        color: dotText,
                        fontSize: 14,
                        fontWeight: '800',
                        fontVariant: ['tabular-nums'],
                      }}>
                      {day.dayOfMonth}
                    </AppText>
                  </View>
                </View>
              );
            })}
          </View>
        </Surface>

        <Surface padding={20} radius="5xl" style={{ marginTop: spacing[12] }}>
          <View style={styles.weekTop}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <AppText variant="eyebrow" color="text3">
                Cette semaine
              </AppText>
              <View testID="week-count" style={[styles.weekCountRow, { marginTop: spacing[6] }]}>
                <AppText
                  variant="callout"
                  color={week.weekDone >= WEEK_GOAL ? 'success' : 'text'}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.6}
                  maxFontSizeMultiplier={1.4}
                  style={styles.weekCountValue}>
                  {week.weekDone}
                </AppText>
                <AppText variant="callout" color="text2" style={styles.weekCountSuffix}>
                  {` / ${WEEK_GOAL} séances`}
                </AppText>
              </View>
            </View>
            <ProgressRing
              progress={Math.min(1, week.weekDone / WEEK_GOAL)}
              size={88}
              strokeWidth={7}
              color={colors.accent}
              trackColor={colors.line}
              accessibilityLabel={`Progression de la semaine : ${week.weekDone} sur ${WEEK_GOAL} séances`}
            />
          </View>

          <AppText variant="callout" color="text2" style={{ marginTop: spacing[14] }}>
            <RichText parts={weekMessageParts} />
          </AppText>
        </Surface>

        <View style={{ marginTop: spacing[12], flexDirection: 'row', gap: spacing[10] }}>
          <StatTile label="Séances" value={String(stats.totalSessions)} testID="stat-sessions" />
          <StatTile label="Séries" value={String(stats.totalSets)} testID="stat-sets" />
          <StatTile
            label="Temps"
            value={durationStat.value}
            unit={durationStat.unit}
            testID="stat-time"
          />
        </View>

        <SectionHead title="Historique" count={historyCount} />
        {history.length === 0 ? (
          <SectionCard>
            <View style={styles.emptyState}>
              <View
                accessible={false}
                style={[styles.emptyIcon, { backgroundColor: colors.surface2 }]}>
                <Ionicons
                  name="calendar-outline"
                  size={21}
                  color={colors.text3}
                  accessible={false}
                />
              </View>
              <AppText
                variant="bodyStrong"
                align="center"
                style={{ marginTop: 11, fontSize: 15, fontWeight: '700' }}>
                Aucune séance pour l’instant
              </AppText>
              <AppText
                variant="footnote"
                color="text3"
                align="center"
                style={{ marginTop: 4, maxWidth: 250, lineHeight: 20 }}>
                Termine ta première séance : elle apparaîtra ici avec sa durée et tes séries
                validées.
              </AppText>
            </View>
          </SectionCard>
        ) : (
          <SectionCard testID="history-list">
            {history.map((log, index) => (
              <View
                key={log.id}
                testID={`history-row-${log.id}`}
                style={[
                  styles.historyRow,
                  {
                    paddingHorizontal: spacing[16],
                    paddingVertical: spacing[14],
                    borderTopWidth: index > 0 ? 1 : 0,
                    borderTopColor: colors.line,
                  },
                ]}>
                <View
                  accessible={false}
                  style={[styles.historyIcon, { backgroundColor: colors.surface2 }]}>
                  <Ionicons
                    name="barbell-outline"
                    size={18}
                    color={colors.text2}
                    accessible={false}
                  />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <AppText
                    variant="callout"
                    numberOfLines={1}
                    style={{ fontSize: 15, fontWeight: '700' }}>
                    {`${formatDayLabel(log.finishedAt)} · ${logSessionHistoryLabel(log)}`}
                  </AppText>
                  <AppText variant="footnote" color="text3" style={{ marginTop: 2 }}>
                    {historyMeta(log)}
                  </AppText>
                </View>
                <AppText
                  variant="footnote"
                  color="text2"
                  style={{ fontSize: 13, fontWeight: '700' }}>
                  {fmtDuration(log.durationSec)}
                </AppText>
              </View>
            ))}
          </SectionCard>
        )}

        <SectionHead title="Repères de progression" />
        <SectionCard testID="tips-list">
          {PROGRESS_TIPS.map((parts, index) => (
            <View
              key={index}
              style={[
                styles.tipRow,
                {
                  paddingHorizontal: spacing[16],
                  paddingVertical: spacing[14],
                  borderTopWidth: index > 0 ? 1 : 0,
                  borderTopColor: colors.line,
                },
              ]}>
              <View
                accessible={false}
                style={[styles.tipIcon, { backgroundColor: colors.surface2 }]}>
                <Ionicons name="checkmark" size={13} color={colors.text2} accessible={false} />
              </View>
              <AppText
                variant="callout"
                color="text2"
                style={{ flex: 1, fontSize: 14, lineHeight: 21 }}>
                <RichText parts={parts} />
              </AppText>
            </View>
          ))}
        </SectionCard>

        <SectionHead title="Réglages" />
        <SectionCard testID="settings-card">
          <View
            style={[
              styles.settingColumn,
              {
                paddingHorizontal: spacing[16],
                paddingVertical: spacing[14],
                gap: spacing[12],
              },
            ]}>
            <SettingLabel
              icon="moon-outline"
              title="Apparence"
              subtitle="Suivre le système ou forcer un thème"
            />
            <ThemeSwitcher value={state.settings.theme} onChange={handleThemeChange} />
          </View>

          <View
            style={[
              styles.settingRow,
              {
                paddingHorizontal: spacing[16],
                paddingVertical: spacing[14],
                borderTopWidth: 1,
                borderTopColor: colors.line,
              },
            ]}>
            <SettingLabel
              icon="volume-medium-outline"
              title="Son en fin de repos"
              subtitle="Un léger carillon pour reprendre"
            />
            <Switch
              value={state.settings.sound}
              onValueChange={setSoundEnabled}
              accessibilityLabel="Son en fin de repos"
              testID="sound-switch"
            />
          </View>

          <RemindersSection />

          <View
            style={[
              styles.settingRow,
              {
                paddingHorizontal: spacing[16],
                paddingVertical: spacing[14],
                borderTopWidth: 1,
                borderTopColor: colors.line,
              },
            ]}>
            <SettingLabel
              icon="sunny-outline"
              title="Écran allumé"
              subtitle={screenAwakeStatusLabel(screenAwakeStatus)}
              subtitleTestID="screen-awake-status"
            />
          </View>

          {onOpenCoach ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Coach IA"
              accessibilityHint="Ouvre le coach IA, réservé aux comptes connectés avec consentement"
              onPress={() => onOpenCoach()}
              testID="coach-settings-button"
              style={({ pressed }) => [
                styles.settingRow,
                {
                  minHeight: 48,
                  paddingHorizontal: spacing[16],
                  paddingVertical: spacing[14],
                  borderTopWidth: 1,
                  borderTopColor: colors.line,
                  backgroundColor: pressed ? colors.surface2 : 'transparent',
                },
                pressed && !accessibility.reduceMotion ? styles.pressed : null,
              ]}>
              <SettingLabel
                icon="chatbubbles-outline"
                title="Coach IA"
                subtitle="Assistant musculation · compte requis"
              />
              <Ionicons name="chevron-forward" size={18} color={colors.text3} accessible={false} />
            </Pressable>
          ) : null}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Compte : ${accountStatus}`}
            accessibilityHint={accountHint}
            onPress={() => onOpenAccount?.()}
            testID="account-settings-button"
            style={({ pressed }) => [
              styles.settingRow,
              {
                minHeight: 48,
                paddingHorizontal: spacing[16],
                paddingVertical: spacing[14],
                borderTopWidth: 1,
                borderTopColor: colors.line,
                backgroundColor: pressed ? colors.surface2 : 'transparent',
              },
              pressed && !accessibility.reduceMotion ? styles.pressed : null,
            ]}>
            <SettingLabel
              icon="person-circle-outline"
              title="Compte"
              subtitle={accountStatus}
              subtitleTestID="account-settings-status"
            />
            <Ionicons name="chevron-forward" size={18} color={colors.text3} accessible={false} />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Confidentialité et politique de confidentialité"
            accessibilityHint="Ouvre la politique de confidentialité dans l’application"
            onPress={() => onOpenPrivacy?.()}
            testID="privacy-settings-button"
            style={({ pressed }) => [
              styles.settingRow,
              {
                minHeight: 48,
                paddingHorizontal: spacing[16],
                paddingVertical: spacing[14],
                borderTopWidth: 1,
                borderTopColor: colors.line,
                backgroundColor: pressed ? colors.surface2 : 'transparent',
              },
              pressed && !accessibility.reduceMotion ? styles.pressed : null,
            ]}>
            <SettingLabel
              icon="shield-checkmark-outline"
              title="Confidentialité"
              subtitle={`Politique · ${PRIVACY_POLICY_LABEL}`}
              subtitleTestID="privacy-settings-status"
            />
            <Ionicons name="chevron-forward" size={18} color={colors.text3} accessible={false} />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Importer mes données"
            accessibilityHint="Colle un export JSON de la PWA Soma"
            onPress={() => setImportOpen(true)}
            testID="import-data-button"
            style={({ pressed }) => [
              styles.settingRow,
              {
                minHeight: 48,
                paddingHorizontal: spacing[16],
                paddingVertical: spacing[14],
                borderTopWidth: 1,
                borderTopColor: colors.line,
                backgroundColor: pressed ? colors.surface2 : 'transparent',
              },
              pressed && !accessibility.reduceMotion ? styles.pressed : null,
            ]}>
            <SettingLabel
              icon="download-outline"
              title="Importer mes données"
              subtitle="Reprendre un export JSON de la PWA"
            />
            <Ionicons name="chevron-forward" size={18} color={colors.text3} accessible={false} />
          </Pressable>
        </SectionCard>

        {hasData ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Effacer mes données"
            onPress={() => setConfirmOpen(true)}
            testID="clear-data-button"
            style={({ pressed }) => [
              styles.dangerLink,
              {
                marginTop: spacing[16],
                minHeight: 48,
                borderRadius: radii.md,
                paddingHorizontal: spacing[16],
                paddingVertical: spacing[12],
                backgroundColor: pressed ? colors.dangerSoft : 'transparent',
              },
              pressed && !accessibility.reduceMotion ? styles.pressed : null,
            ]}>
            <Ionicons name="trash-outline" size={17} color={colors.danger} accessible={false} />
            <AppText variant="callout" color="danger" style={{ fontSize: 14, fontWeight: '700' }}>
              Effacer mes données
            </AppText>
          </Pressable>
        ) : null}

        <SectionHead title="À propos" />
        <SectionCard testID="about-card">
          <View
            style={{
              paddingHorizontal: spacing[16],
              paddingTop: spacing[14],
              gap: spacing[4],
            }}>
            <AppText variant="bodyStrong" style={{ fontSize: 15 }}>
              {`Soma v${appVersion}`}
            </AppText>
            <AppText variant="footnote" color="text3">
              Sans compte, tes données restent uniquement sur cet appareil.
            </AppText>
          </View>
          <CreditText prefix="Illustrations et données d’exercices" />
        </SectionCard>
      </Screen>

      <ImportDataSheet
        visible={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={handleImported}
      />

      <ConfirmDialog
        visible={confirmOpen}
        title="Effacer les données de cet appareil ?"
        description="Efface de cet appareil l’historique des séances, les programmes personnalisés et la séance en cours. Le thème, le son et la preuve locale de consentement sont conservés. Les données de ton compte (si connecté) ne sont pas supprimées et peuvent revenir à la prochaine synchronisation."
        confirmLabel="Effacer de l’appareil"
        cancelLabel="Annuler"
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleConfirmClear}
      />

      <Toast message={toastMessage} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  weekTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  weekCountRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    minWidth: 0,
  },
  weekCountValue: {
    fontSize: 44,
    lineHeight: 48,
    letterSpacing: -1.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
  },
  weekCountSuffix: {
    flexShrink: 1,
    fontSize: 15,
    fontWeight: '600',
  },
  weekDays: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  day: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    gap: 6,
  },
  dayDot: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stat: {
    flex: 1,
    minWidth: 0,
  },
  statValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    minWidth: 0,
  },
  statValue: {
    fontSize: 38,
    lineHeight: 42,
    letterSpacing: -1.2,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
  },
  groupCard: {
    overflow: 'hidden',
  },
  emptyState: {
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 26,
    paddingBottom: 24,
  },
  emptyIcon: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  historyIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tipRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  tipIcon: {
    width: 24,
    height: 24,
    marginTop: 1,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingColumn: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
  },
  settingLabel: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  settingIcon: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  pressed: {
    transform: [{ scale: 0.985 }],
  },
});
