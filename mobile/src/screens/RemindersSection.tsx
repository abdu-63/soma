import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { AppState as RNAppState, Pressable, StyleSheet, View } from 'react-native';

import {
  REMINDER_DAY_LABELS,
  REMINDER_DAY_SHORT_LABELS,
  adjustReminderTime,
  describeReminderSchedule,
  detectDeviceTimeZone,
  resolvePrograms,
  validateReminderSettings,
} from '@/domain';
import type { ReminderSettings } from '@/domain';
import {
  getReminderPermission,
  openNotificationSettings,
  replanReminders,
  requestReminderPermission,
  useReminderReplanStatus,
  type ReminderNotificationGateway,
} from '@/reminders';
import { resolveReminderTimezone } from '@/reminders/occurrences';
import { stateStore } from '@/storage';
import { useTheme } from '@/theme';
import { AppText, Button, ConfirmDialog, Switch } from '@/ui';

import { updateReminderSettings, useAppState } from './appState';

export interface RemindersSectionProps {
  gateway?: ReminderNotificationGateway;
  deviceTimeZone?: () => string;
  now?: () => number;
}

const PERMISSION_DENIED_MESSAGE =
  'Notifications refusées. Autorise les notifications dans les réglages de l’appareil pour activer les rappels.';
const PERMISSION_ERROR_MESSAGE =
  'Impossible de vérifier l’autorisation des notifications. Réessaie dans un instant.';

function Chip({
  label,
  selected,
  onPress,
  accessibilityLabel,
  testID,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  accessibilityLabel: string;
  testID: string;
}) {
  const { theme, accessibility } = useTheme();
  const { colors, radii, touchTargets } = theme;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected }}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.chip,
        {
          minHeight: touchTargets.min,
          borderRadius: radii.pill,
          backgroundColor: selected ? colors.accentFill : colors.surface2,
          borderColor: selected
            ? colors.accentFill
            : theme.highContrast
              ? colors.lineStrong
              : colors.line,
        },
        pressed && !accessibility.reduceMotion && styles.pressed,
      ]}>
      <AppText
        variant="footnote"
        color={selected ? 'accentContrast' : 'text2'}
        style={{ fontWeight: '700' }}>
        {label}
      </AppText>
    </Pressable>
  );
}

function StepButton({
  label,
  accessibilityLabel,
  onPress,
  testID,
}: {
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
  testID: string;
}) {
  const { theme, accessibility } = useTheme();
  const { colors, radii, touchTargets } = theme;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.stepButton,
        {
          minWidth: touchTargets.min,
          minHeight: touchTargets.min,
          borderRadius: radii.md,
          backgroundColor: colors.surface2,
          borderColor: theme.highContrast ? colors.lineStrong : colors.line,
        },
        pressed && !accessibility.reduceMotion && styles.pressed,
      ]}>
      <AppText variant="bodyStrong" color="text" style={{ fontWeight: '800' }}>
        {label}
      </AppText>
    </Pressable>
  );
}

export function RemindersSection({
  gateway,
  deviceTimeZone = detectDeviceTimeZone,
  now = Date.now,
}: RemindersSectionProps = {}) {
  const { theme } = useTheme();
  const { colors, radii, spacing } = theme;
  const state = useAppState();
  const reminders = state.reminders;
  const replanStatus = useReminderReplanStatus();
  const [explanationOpen, setExplanationOpen] = useState(false);
  const [validationMessage, setValidationMessage] = useState<string | null>(null);
  const [permissionMessage, setPermissionMessage] = useState<string | null>(null);
  const [permissionDenied, setPermissionDenied] = useState(false);

  const timeZone = resolveReminderTimezone(reminders, deviceTimeZone());
  const programs = resolvePrograms(state.programs);
  const selectedProgram =
    reminders.programId !== null
      ? programs.find((program) => program.id === reminders.programId)
      : undefined;

  const triggerReplan = () => {
    void replanReminders({
      state: stateStore.getState(),
      now: now(),
      gateway,
      deviceTimeZone: deviceTimeZone(),
    }).catch(() => undefined);
  };

  useEffect(() => {
    let subscription: ReturnType<typeof RNAppState.addEventListener> | null = null;
    try {
      subscription = RNAppState.addEventListener('change', (nextState) => {
        if (nextState !== 'active') return;
        void (async () => {
          try {
            const permission = await getReminderPermission(gateway);
            if (permission.status !== 'granted') return;
            setPermissionMessage(null);
            setPermissionDenied(false);
            setExplanationOpen(false);
            if (stateStore.getState().reminders.enabled) {
              await replanReminders({
                state: stateStore.getState(),
                now: now(),
                gateway,
                deviceTimeZone: deviceTimeZone(),
              }).catch(() => undefined);
            }
          } catch {
            // Vérification best-effort au retour au premier plan.
          }
        })();
      });
    } catch {
      subscription = null;
    }
    return () => {
      subscription?.remove();
    };
  }, [gateway, deviceTimeZone, now]);

  const applyPatch = (patch: Partial<ReminderSettings>): boolean => {
    const result = updateReminderSettings(patch);
    if (!result.ok) {
      setValidationMessage(result.error);
      return false;
    }
    setValidationMessage(null);
    triggerReplan();
    return true;
  };

  const enableReminders = (): void => {
    setPermissionMessage(null);
    setPermissionDenied(false);
    applyPatch({ enabled: true });
  };

  const handleToggle = (next: boolean): void => {
    setValidationMessage(null);
    if (!next) {
      setPermissionMessage(null);
      setPermissionDenied(false);
      applyPatch({ enabled: false });
      return;
    }
    const candidate = validateReminderSettings({ ...reminders, enabled: true }, state.programs);
    if (!candidate.ok) {
      setValidationMessage(candidate.error);
      return;
    }
    void (async () => {
      try {
        const permission = await getReminderPermission(gateway);
        if (permission.status === 'granted') {
          enableReminders();
          return;
        }
        if (permission.status === 'denied' && !permission.canAskAgain) {
          // Refus définitif : le prompt système ne s'afficherait plus.
          setExplanationOpen(false);
          setPermissionDenied(true);
          setPermissionMessage(PERMISSION_DENIED_MESSAGE);
          return;
        }
        setPermissionMessage(null);
        setPermissionDenied(false);
        setExplanationOpen(true);
      } catch {
        setPermissionMessage(PERMISSION_ERROR_MESSAGE);
      }
    })();
  };

  const handleBannerAuthorize = (): void => {
    void (async () => {
      try {
        const permission = await getReminderPermission(gateway);
        if (permission.status === 'granted') {
          setPermissionMessage(null);
          setPermissionDenied(false);
          triggerReplan();
          return;
        }
        if (!permission.canAskAgain) {
          openNotificationSettings();
          return;
        }
        const requested = await requestReminderPermission(gateway);
        if (requested.status === 'granted') {
          setPermissionMessage(null);
          setPermissionDenied(false);
          triggerReplan();
          return;
        }
        setPermissionDenied(true);
        setPermissionMessage(PERMISSION_DENIED_MESSAGE);
      } catch {
        setPermissionDenied(true);
        setPermissionMessage(PERMISSION_ERROR_MESSAGE);
      }
    })();
  };

  const handleConfirmPermission = (): void => {
    setExplanationOpen(false);
    void (async () => {
      try {
        const permission = await requestReminderPermission(gateway);
        if (permission.status === 'granted') {
          enableReminders();
          return;
        }
        setPermissionDenied(true);
        setPermissionMessage(PERMISSION_DENIED_MESSAGE);
      } catch {
        setPermissionDenied(true);
        setPermissionMessage(PERMISSION_ERROR_MESSAGE);
      }
    })();
  };

  const toggleDay = (day: number): void => {
    const days = reminders.days.includes(day)
      ? reminders.days.filter((value) => value !== day)
      : [...reminders.days, day].sort((a, b) => a - b);
    applyPatch({ days });
  };

  const changeTime = (deltaHours: number, deltaMinutes: number): void => {
    const time = adjustReminderTime(reminders.time, deltaHours, deltaMinutes);
    applyPatch({ time });
  };

  const toggleTimezone = (): void => {
    applyPatch({ timezone: reminders.timezone === null ? deviceTimeZone() : null });
  };

  const summaryText = describeReminderSchedule(reminders);
  const timezoneModeLabel = reminders.timezone === null ? 'automatique' : 'fixé';

  return (
    <View
      testID="reminders-settings"
      style={[
        styles.root,
        {
          borderTopWidth: 1,
          borderTopColor: colors.line,
          paddingHorizontal: spacing[16],
          paddingVertical: spacing[14],
          gap: spacing[12],
        },
      ]}>
      <View style={styles.headerRow}>
        <View style={styles.labelBlock}>
          <View
            accessible={false}
            style={[styles.iconBadge, { backgroundColor: colors.surface2, borderRadius: 19 }]}>
            <Ionicons name="notifications-outline" size={18} color={colors.text2} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <AppText variant="bodyStrong" style={{ fontSize: 15, fontWeight: '700' }}>
              Rappels de séance
            </AppText>
            <AppText
              variant="footnote"
              color="text3"
              testID="reminders-summary"
              style={{ marginTop: 1 }}>
              {summaryText}
            </AppText>
          </View>
        </View>
        <Switch
          value={reminders.enabled}
          onValueChange={handleToggle}
          accessibilityLabel="Rappels de séance"
          testID="reminders-switch"
        />
      </View>

      <View style={styles.group}>
        <AppText variant="eyebrow" color="text3">
          JOURS
        </AppText>
        <View style={styles.chipsRow}>
          {REMINDER_DAY_SHORT_LABELS.map((shortLabel, day) => {
            const selected = reminders.days.includes(day);
            const fullLabel = REMINDER_DAY_LABELS[day];
            return (
              <Chip
                key={day}
                label={shortLabel}
                selected={selected}
                onPress={() => toggleDay(day)}
                accessibilityLabel={fullLabel.charAt(0).toUpperCase() + fullLabel.slice(1)}
                testID={`reminder-day-${day}`}
              />
            );
          })}
        </View>
      </View>

      <View style={styles.group}>
        <AppText variant="eyebrow" color="text3">
          HEURE
        </AppText>
        <View style={styles.timeRow}>
          <View style={styles.timeUnit}>
            <StepButton
              label="−"
              accessibilityLabel="Heure précédente"
              onPress={() => changeTime(-1, 0)}
              testID="reminder-hour-minus"
            />
            <AppText variant="bodyStrong" testID="reminders-time" style={{ fontWeight: '800' }}>
              {reminders.time}
            </AppText>
            <StepButton
              label="+"
              accessibilityLabel="Heure suivante"
              onPress={() => changeTime(1, 0)}
              testID="reminder-hour-plus"
            />
          </View>
          <View style={styles.timeUnit}>
            <StepButton
              label="−"
              accessibilityLabel="Minutes précédentes"
              onPress={() => changeTime(0, -5)}
              testID="reminder-minute-minus"
            />
            <StepButton
              label="+"
              accessibilityLabel="Minutes suivantes"
              onPress={() => changeTime(0, 5)}
              testID="reminder-minute-plus"
            />
          </View>
        </View>
      </View>

      <View style={styles.group}>
        <AppText variant="eyebrow" color="text3">
          FUSEAU HORAIRE
        </AppText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Fuseau horaire : ${timeZone}, ${timezoneModeLabel}`}
          accessibilityHint="Bascule entre le fuseau de l’appareil et le fuseau actuel fixé"
          onPress={toggleTimezone}
          testID="reminder-timezone-toggle"
          style={({ pressed }) => [
            styles.rowButton,
            {
              borderRadius: radii.md,
              backgroundColor: colors.surface2,
              borderColor: theme.highContrast ? colors.lineStrong : colors.line,
            },
            pressed && styles.pressed,
          ]}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <AppText variant="callout" style={{ fontSize: 14, fontWeight: '700' }}>
              {timeZone}
            </AppText>
            <AppText variant="footnote" color="text3" testID="reminders-timezone-mode">
              {reminders.timezone === null ? 'Suit le fuseau de l’appareil' : 'Fuseau fixé'}
            </AppText>
          </View>
          <Ionicons name="swap-horizontal" size={18} color={colors.text3} accessible={false} />
        </Pressable>
      </View>

      <View style={styles.group}>
        <AppText variant="eyebrow" color="text3">
          PROGRAMME ET SÉANCE (FACULTATIF)
        </AppText>
        <View style={styles.chipsRow}>
          <Chip
            label="Séance suivante suggérée"
            selected={reminders.programId === null}
            onPress={() => applyPatch({ programId: null, sessionId: null })}
            accessibilityLabel="Programme et séance suggérés automatiquement"
            testID="reminder-program-auto"
          />
          {programs.map((program) => (
            <Chip
              key={program.id}
              label={program.name}
              selected={reminders.programId === program.id}
              onPress={() => applyPatch({ programId: program.id, sessionId: null })}
              accessibilityLabel={`Programme ${program.name}`}
              testID={`reminder-program-${program.id}`}
            />
          ))}
        </View>
        {selectedProgram ? (
          <View style={styles.chipsRow}>
            <Chip
              label="Séance suivante du programme"
              selected={reminders.sessionId === null}
              onPress={() => applyPatch({ sessionId: null })}
              accessibilityLabel={`Séance suivante du programme ${selectedProgram.name}`}
              testID="reminder-session-auto"
            />
            {selectedProgram.sessions.map((session) => (
              <Chip
                key={session.id}
                label={session.name}
                selected={reminders.sessionId === session.id}
                onPress={() => applyPatch({ sessionId: session.id })}
                accessibilityLabel={
                  /^séance\b/i.test(session.name) ? session.name : `Séance ${session.name}`
                }
                testID={`reminder-session-${session.id}`}
              />
            ))}
          </View>
        ) : null}
      </View>

      {validationMessage ? (
        <AppText
          variant="footnote"
          color="danger"
          accessibilityRole="alert"
          testID="reminders-validation-error">
          {validationMessage}
        </AppText>
      ) : null}

      {permissionMessage ? (
        <View
          style={[
            styles.messageBox,
            { borderRadius: radii.md, backgroundColor: colors.dangerSoft },
          ]}>
          <AppText
            variant="footnote"
            color="danger"
            accessibilityRole="alert"
            testID="reminders-permission-error"
            style={{ lineHeight: 18 }}>
            {permissionMessage}
          </AppText>
          {permissionDenied ? (
            <Button
              label="Ouvrir les réglages"
              variant="soft"
              onPress={openNotificationSettings}
              testID="reminders-open-settings"
              accessibilityLabel="Ouvrir les réglages de notifications de l’appareil"
              style={{ marginTop: 8 }}
            />
          ) : null}
        </View>
      ) : null}

      {reminders.enabled && replanStatus.state === 'permission' ? (
        <View
          testID="reminders-replan-banner"
          style={[
            styles.messageBox,
            { borderRadius: radii.md, backgroundColor: colors.dangerSoft },
          ]}>
          <AppText
            variant="footnote"
            color="danger"
            accessibilityRole="alert"
            testID="reminders-replan-message"
            style={{ lineHeight: 18 }}>
            Les rappels sont activés mais les notifications ne sont pas autorisées sur cet appareil.
            Autorise-les pour recevoir les rappels.
          </AppText>
          <View style={[styles.actionsRow, { marginTop: 8 }]}>
            <Button
              label="Autoriser"
              variant="soft"
              onPress={handleBannerAuthorize}
              testID="reminders-replan-authorize"
              accessibilityLabel="Autoriser les notifications"
            />
            <Button
              label="Ouvrir les réglages"
              variant="soft"
              onPress={openNotificationSettings}
              testID="reminders-replan-open-settings"
              accessibilityLabel="Ouvrir les réglages de notifications de l’appareil"
            />
          </View>
        </View>
      ) : null}

      {reminders.enabled && replanStatus.state === 'scheduling' ? (
        <View
          testID="reminders-replan-banner"
          style={[
            styles.messageBox,
            { borderRadius: radii.md, backgroundColor: colors.dangerSoft },
          ]}>
          <AppText
            variant="footnote"
            color="danger"
            accessibilityRole="alert"
            testID="reminders-replan-message"
            style={{ lineHeight: 18 }}>
            Les rappels sont activés mais la planification des notifications a échoué. Réessaie ou
            ouvre les réglages de l’appareil.
          </AppText>
          <View style={[styles.actionsRow, { marginTop: 8 }]}>
            <Button
              label="Réessayer"
              variant="soft"
              onPress={triggerReplan}
              testID="reminders-replan-retry"
              accessibilityLabel="Réessayer de planifier les rappels"
            />
            <Button
              label="Ouvrir les réglages"
              variant="soft"
              onPress={openNotificationSettings}
              testID="reminders-replan-open-settings"
              accessibilityLabel="Ouvrir les réglages de notifications de l’appareil"
            />
          </View>
        </View>
      ) : null}

      <ConfirmDialog
        visible={explanationOpen}
        title="Activer les rappels de séance ?"
        description="Soma t’enverra une notification locale les jours et à l’heure choisis. Aucune donnée n’est envoyée : tout reste sur cet appareil."
        confirmLabel="Autoriser les notifications"
        cancelLabel="Plus tard"
        onCancel={() => setExplanationOpen(false)}
        onConfirm={handleConfirmPermission}
        testID="reminders-permission-dialog"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
  },
  labelBlock: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconBadge: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  group: {
    gap: 8,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minWidth: 44,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flexWrap: 'wrap',
  },
  timeUnit: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepButton: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  rowButton: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
  },
  messageBox: {
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pressed: {
    opacity: 0.78,
  },
});
