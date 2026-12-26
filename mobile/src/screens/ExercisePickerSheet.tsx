import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  EQUIPMENT_LABELS,
  FILTER_EQUIPMENT,
  FILTER_MUSCLE_GROUPS,
  MUSCLE_GROUP_LABELS,
  filterExercises,
  getExerciseImage,
} from '@/domain';
import type { Equipment, Exercise, MuscleGroup } from '@/domain';
import { useTheme } from '@/theme';
import { AppText, Button, IconButton } from '@/ui';

export interface ExercisePickerSheetProps {
  visible: boolean;
  /** Identifiants d'exercices déjà présents dans la séance (désactivés). */
  existingExerciseIds: readonly string[];
  /** Places restantes dans la séance (mode ajout) : les options au-delà sont désactivées. */
  remainingSlots?: number;
  /** Retourner `false` pour refuser l'ajout et garder la feuille ouverte. */
  onAdd?: (exerciseIds: string[]) => boolean | void;
  /** Retourner `false` pour refuser le remplacement et garder la feuille ouverte. */
  onReplace?: (rowId: string, exerciseId: string) => boolean | void;
  /** Mode remplacement : une seule sélection, pour la ligne ciblée. */
  replaceRowId?: string | null;
  /** Exercice actuel de la ligne remplacée (marqué « Exercice actuel »). */
  currentExerciseId?: string | null;
  onClose: () => void;
  testID?: string;
}

interface FilterChipProps {
  label: string;
  selected: boolean;
  onPress: () => void;
  testID?: string;
  accessibilityLabel?: string;
}

function FilterChip({ label, selected, onPress, testID, accessibilityLabel }: FilterChipProps) {
  const { theme, accessibility } = useTheme();
  const { colors, radii } = theme;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected }}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.chip,
        {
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
      {selected ? (
        <Ionicons name="checkmark" size={15} color={colors.accentContrast} accessible={false} />
      ) : null}
      <AppText variant="chip" color={selected ? 'accentContrast' : 'text2'}>
        {label}
      </AppText>
    </Pressable>
  );
}

interface ExerciseOptionProps {
  exercise: Exercise;
  selected: boolean;
  statusLabel: string | null;
  disabled: boolean;
  replaceMode: boolean;
  onPress: () => void;
}

function ExerciseOption({
  exercise,
  selected,
  statusLabel,
  disabled,
  replaceMode,
  onPress,
}: ExerciseOptionProps) {
  const { theme, accessibility } = useTheme();
  const { colors, radii } = theme;
  const imageSource = getExerciseImage(exercise.id);
  const accessibilityLabel = disabled
    ? `${exercise.name}, ${statusLabel ?? 'déjà dans la séance'}`
    : selected
      ? `${exercise.name}, sélectionné`
      : replaceMode
        ? `Choisir ${exercise.name}`
        : `Ajouter ${exercise.name} à la séance`;

  return (
    <Pressable
      accessibilityRole={replaceMode ? 'radio' : 'checkbox'}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={`exercise-option-${exercise.id}`}
      style={({ pressed }) => [
        styles.option,
        {
          borderBottomColor: colors.line,
          backgroundColor: pressed && !accessibility.reduceMotion ? colors.surface2 : 'transparent',
        },
        disabled && styles.disabled,
      ]}>
      <View
        accessible={false}
        testID={`exercise-option-media-${exercise.id}`}
        style={[
          styles.thumb,
          {
            borderRadius: radii.md,
            backgroundColor: colors.surface,
            borderColor: theme.highContrast ? colors.lineStrong : colors.line,
          },
        ]}>
        {imageSource !== undefined ? (
          <Image
            source={imageSource}
            style={styles.thumbImage}
            resizeMode="contain"
            accessible={false}
            accessibilityIgnoresInvertColors
          />
        ) : (
          <Ionicons name="barbell-outline" size={22} color={colors.text3} accessible={false} />
        )}
      </View>
      <View style={styles.optionCopy}>
        <AppText
          variant="bodyStrong"
          color={disabled ? 'text3' : 'text'}
          style={{ fontSize: 15, lineHeight: 20 }}
          numberOfLines={1}>
          {exercise.name}
        </AppText>
        <AppText variant="footnote" color="text3" style={{ marginTop: 2 }} numberOfLines={2}>
          {`${exercise.muscles} · ${EQUIPMENT_LABELS[exercise.equipment]}`}
        </AppText>
        {statusLabel ? (
          <AppText
            variant="footnote"
            color={selected ? 'accentInk' : 'text3'}
            style={{ marginTop: 4, fontWeight: '700' }}>
            {statusLabel}
          </AppText>
        ) : null}
      </View>
      {disabled ? (
        <View
          accessible={false}
          style={[
            styles.checkbox,
            replaceMode && styles.radio,
            { borderColor: colors.line, backgroundColor: colors.surface2 },
          ]}
        />
      ) : (
        <View
          accessible={false}
          style={[
            styles.checkbox,
            replaceMode && styles.radio,
            {
              borderColor: selected ? colors.accent : colors.lineStrong,
              backgroundColor: selected ? colors.accentFill : colors.surface,
            },
          ]}>
          {selected ? (
            <Ionicons name="checkmark" size={16} color={colors.accentContrast} accessible={false} />
          ) : null}
        </View>
      )}
    </Pressable>
  );
}

function ExercisePickerSheetContent({
  existingExerciseIds,
  remainingSlots,
  onAdd,
  onReplace,
  replaceRowId = null,
  currentExerciseId = null,
  onClose,
  testID = 'exercise-picker',
}: Omit<ExercisePickerSheetProps, 'visible'>) {
  const { theme, accessibility } = useTheme();
  const { colors, radii, spacing } = theme;
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [muscleGroup, setMuscleGroup] = useState<MuscleGroup | null>(null);
  const [equipment, setEquipment] = useState<Equipment | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const replaceMode = replaceRowId !== null;
  const existingSet = useMemo(() => new Set(existingExerciseIds), [existingExerciseIds]);
  const results = useMemo(() => {
    const filtered = filterExercises({ query, muscleGroup, equipment });
    return [...filtered].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  }, [query, muscleGroup, equipment]);

  const toggleSelection = (exerciseId: string) => {
    if (existingSet.has(exerciseId)) return;
    setSelectedIds((current) => {
      if (current.includes(exerciseId)) {
        return current.filter((candidate) => candidate !== exerciseId);
      }
      if (replaceMode) return [exerciseId];
      if (remainingSlots !== undefined && current.length >= remainingSlots) return current;
      return [...current, exerciseId];
    });
  };

  const clearFilters = () => {
    setQuery('');
    setMuscleGroup(null);
    setEquipment(null);
  };

  const hasActiveFilters = query.trim() !== '' || muscleGroup !== null || equipment !== null;
  const count = selectedIds.length;
  const confirmLabel = replaceMode
    ? count === 1
      ? 'Remplacer par cet exercice'
      : 'Remplacer l’exercice'
    : count === 0
      ? 'Ajouter des exercices'
      : `Ajouter ${count} exercice${count > 1 ? 's' : ''}`;

  const handleConfirm = () => {
    if (count === 0) return;
    let accepted = false;
    if (replaceMode && replaceRowId && onReplace) {
      const [exerciseId] = selectedIds;
      if (exerciseId) accepted = onReplace(replaceRowId, exerciseId) !== false;
    } else if (!replaceMode && onAdd) {
      accepted = onAdd([...selectedIds]) !== false;
    }
    if (accepted) onClose();
  };

  const selectionSummary =
    count === 0
      ? 'Aucun exercice sélectionné'
      : `${count} exercice${count > 1 ? 's' : ''} sélectionné${count > 1 ? 's' : ''}`;
  const remainingPlaces =
    !replaceMode && remainingSlots !== undefined ? Math.max(0, remainingSlots - count) : null;

  return (
    <Modal
      visible
      animationType={accessibility.reduceMotion ? 'none' : 'slide'}
      onRequestClose={onClose}
      statusBarTranslucent>
      <View
        testID={testID}
        accessibilityViewIsModal
        style={[
          styles.root,
          {
            backgroundColor: colors.bg,
            paddingTop: insets.top + spacing[8],
            paddingLeft: spacing[18],
            paddingRight: spacing[18],
          },
        ]}>
        <View style={styles.header}>
          <View style={styles.headerCopy}>
            <AppText variant="eyebrow" color="accentInk">
              Bibliothèque
            </AppText>
            <AppText
              variant="title"
              accessibilityRole="header"
              style={{ fontSize: 24, lineHeight: 27, marginTop: spacing[2] }}>
              {replaceMode ? 'Remplacer l’exercice' : 'Ajouter des exercices'}
            </AppText>
          </View>
          <IconButton
            icon="close"
            accessibilityLabel="Fermer la feuille d’ajout d’exercices"
            onPress={onClose}
            testID={`${testID}-close`}
          />
        </View>

        <TextInput
          value={query}
          onChangeText={setQuery}
          autoFocus
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          placeholder="Rechercher un exercice ou un muscle"
          placeholderTextColor={colors.text3}
          selectionColor={colors.accent}
          accessibilityLabel="Rechercher un exercice"
          testID={`${testID}-search`}
          style={[
            styles.search,
            {
              marginTop: spacing[12],
              minHeight: 46,
              paddingHorizontal: spacing[14],
              borderRadius: radii.lg,
              backgroundColor: colors.surface2,
              borderColor: theme.highContrast ? colors.lineStrong : colors.line,
              color: colors.text,
            },
          ]}
        />

        <View style={{ marginTop: spacing[10] }}>
          <AppText variant="footnote" color="text3" style={{ marginBottom: spacing[4] }}>
            Muscle
          </AppText>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
            <FilterChip
              label="Tous"
              selected={muscleGroup === null}
              onPress={() => setMuscleGroup(null)}
              testID={`${testID}-muscle-all`}
              accessibilityLabel="Tous les muscles"
            />
            {FILTER_MUSCLE_GROUPS.map((group) => (
              <FilterChip
                key={group}
                label={MUSCLE_GROUP_LABELS[group]}
                selected={muscleGroup === group}
                onPress={() => setMuscleGroup((current) => (current === group ? null : group))}
                testID={`${testID}-muscle-${group}`}
                accessibilityLabel={`Filtrer par muscle : ${MUSCLE_GROUP_LABELS[group]}`}
              />
            ))}
          </ScrollView>
        </View>

        <View style={{ marginTop: spacing[8] }}>
          <AppText variant="footnote" color="text3" style={{ marginBottom: spacing[4] }}>
            Matériel
          </AppText>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
            <FilterChip
              label="Tous"
              selected={equipment === null}
              onPress={() => setEquipment(null)}
              testID={`${testID}-equipment-all`}
              accessibilityLabel="Tout le matériel"
            />
            {FILTER_EQUIPMENT.map((item) => (
              <FilterChip
                key={item}
                label={EQUIPMENT_LABELS[item]}
                selected={equipment === item}
                onPress={() => setEquipment((current) => (current === item ? null : item))}
                testID={`${testID}-equipment-${item}`}
                accessibilityLabel={`Filtrer par matériel : ${EQUIPMENT_LABELS[item]}`}
              />
            ))}
          </ScrollView>
        </View>

        <View style={styles.resultsHeader}>
          <AppText variant="footnote" color="text3" testID={`${testID}-result-count`}>
            {`${results.length} exercice${results.length > 1 ? 's' : ''}`}
          </AppText>
          {hasActiveFilters ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Effacer la recherche et les filtres"
              onPress={clearFilters}
              testID={`${testID}-reset`}
              style={styles.linkButton}>
              <AppText variant="footnote" color="accentInk" style={{ fontWeight: '700' }}>
                Effacer les filtres
              </AppText>
            </Pressable>
          ) : null}
        </View>

        {results.length === 0 ? (
          <View testID={`${testID}-empty`} style={styles.empty}>
            <Ionicons name="search-outline" size={30} color={colors.text3} accessible={false} />
            <AppText align="center" style={{ marginTop: spacing[10], fontWeight: '700' }}>
              Aucun exercice ne correspond à ta recherche
            </AppText>
            <AppText variant="footnote" color="text3" align="center" style={{ marginTop: 4 }}>
              Essaie un autre mot ou retire un filtre.
            </AppText>
            <Button
              label="Effacer les filtres"
              variant="soft"
              onPress={clearFilters}
              testID={`${testID}-empty-clear`}
              style={{ marginTop: spacing[14] }}
            />
          </View>
        ) : (
          <ScrollView
            style={{ flex: 1, marginTop: spacing[4] }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            {results.map((exercise) => {
              const existing = existingSet.has(exercise.id);
              const selected = selectedIds.includes(exercise.id);
              const isCurrent = replaceMode && exercise.id === currentExerciseId;
              const limitBlocked =
                !replaceMode &&
                remainingSlots !== undefined &&
                !selected &&
                !existing &&
                selectedIds.length >= remainingSlots;
              const disabled = existing || limitBlocked;
              const statusLabel = isCurrent
                ? 'Exercice actuel'
                : existing
                  ? 'Déjà dans la séance'
                  : limitBlocked
                    ? 'Limite atteinte'
                    : selected
                      ? 'Sélectionné'
                      : null;
              return (
                <ExerciseOption
                  key={exercise.id}
                  exercise={exercise}
                  selected={selected}
                  statusLabel={statusLabel}
                  disabled={disabled}
                  replaceMode={replaceMode}
                  onPress={() => toggleSelection(exercise.id)}
                />
              );
            })}
          </ScrollView>
        )}

        <View
          style={[
            styles.footer,
            {
              borderTopColor: colors.line,
              paddingTop: spacing[10],
              paddingBottom: Math.max(insets.bottom, spacing[12]),
            },
          ]}>
          <AppText
            variant="footnote"
            color="text3"
            align="center"
            testID={`${testID}-selection-count`}
            style={{ marginBottom: remainingPlaces === null ? spacing[8] : 2 }}>
            {selectionSummary}
          </AppText>
          {remainingPlaces !== null ? (
            <AppText
              variant="footnote"
              color={remainingPlaces === 0 ? 'accentInk' : 'text3'}
              align="center"
              testID={`${testID}-remaining`}
              style={{ marginBottom: spacing[8], fontWeight: '600' }}>
              {remainingPlaces > 1
                ? `${remainingPlaces} places restantes`
                : `${remainingPlaces} place restante`}
            </AppText>
          ) : null}
          <Button
            label={confirmLabel}
            onPress={handleConfirm}
            disabled={
              count === 0 ||
              (!replaceMode && remainingSlots !== undefined && count > remainingSlots)
            }
            testID={`${testID}-confirm`}
            block
          />
        </View>
      </View>
    </Modal>
  );
}

/** Feuille plein écran d'ajout (ou de remplacement) d'exercices du catalogue. */
export function ExercisePickerSheet({ visible, ...rest }: ExercisePickerSheetProps) {
  if (!visible) return null;
  return <ExercisePickerSheetContent {...rest} />;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerCopy: {
    flex: 1,
    minWidth: 0,
  },
  search: {
    borderWidth: 1,
    fontSize: 16,
    lineHeight: 22,
  },
  chip: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 12,
    borderWidth: 1,
  },
  pressed: {
    opacity: 0.78,
  },
  resultsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: 10,
  },
  linkButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 40,
  },
  option: {
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  disabled: {
    opacity: 0.55,
  },
  thumb: {
    width: 48,
    height: 48,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  optionCopy: {
    flex: 1,
    minWidth: 0,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radio: {
    borderRadius: 999,
  },
  footer: {
    borderTopWidth: 1,
  },
});
