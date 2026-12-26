import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { AccessibilityInfo, BackHandler, TextInput } from 'react-native';

import {
  CATALOG,
  MAX_EXERCISES_PER_SESSION,
  PROGRAM_ERRORS,
  appStateSchema,
  defaultAppState,
  findCatalogExercise,
} from '@/domain';
import { hideToast } from '@/player/notices';
import { ExercisePickerSheet, SessionEditorScreen } from '@/screens';
import {
  addCustomProgramSession,
  addCustomProgramSessionExercises,
  createCustomProgram,
  duplicateCustomProgramSession,
  selectProgramSession,
} from '@/screens/appState';
import { stateStore } from '@/storage';
import { ThemeProvider } from '@/theme';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

jest.mock('react-native-gesture-handler', () => {
  const React = jest.requireActual('react') as typeof import('react');
  return {
    GestureHandlerRootView: ({ children }: { children?: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    GestureDetector: ({ children }: { children?: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    usePanGesture: () => ({}),
  };
});

jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: jest.fn(() => 'light'),
}));

const NOW = Date.UTC(2026, 11, 25, 18, 0, 0);

async function resetStore(): Promise<void> {
  hideToast();
  stateStore.setState(defaultAppState());
  await stateStore.flush();
}

function seedProgram(name = 'Maison', withSecondSession = false): string {
  const created = createCustomProgram(name, NOW);
  if (!created.ok || !created.program) throw new Error('Création de programme attendue');
  if (withSecondSession) {
    const added = addCustomProgramSession(created.program.id, NOW + 1000);
    if (!added.ok) throw new Error('Ajout de séance attendu');
  }
  return created.program.id;
}

function seedExercises(programId: string, exerciseIds: string[]): void {
  const result = addCustomProgramSessionExercises(programId, 'session-1', exerciseIds, NOW + 2000);
  if (!result.ok) throw new Error(`Ajout d’exercices attendu : ${result.error}`);
}

async function renderEditor(programId: string, sessionId = 'session-1', onClose = jest.fn()) {
  await render(
    <ThemeProvider>
      <SessionEditorScreen programId={programId} sessionId={sessionId} onClose={onClose} />
    </ThemeProvider>
  );
  return { onClose };
}

describe('SessionEditorScreen', () => {
  beforeEach(async () => {
    await resetStore();
  });

  it('affiche une séance vide, valide le nom dans le champ et enregistre', async () => {
    const programId = seedProgram('Maison', true);
    const { onClose } = await renderEditor(programId, 'session-1');

    expect(screen.getByRole('header', { name: 'Modifier la séance' })).toBeOnTheScreen();
    expect(screen.getByTestId('session-name-input').props.value).toBe('Séance A');
    expect(screen.getByTestId('session-editor-summary')).toHaveTextContent('0 exercice · 0 série');
    expect(screen.getByTestId('session-editor-empty')).toBeOnTheScreen();
    expect(screen.getByTestId('add-exercise-button').props.accessibilityState).toEqual({
      disabled: false,
    });

    await fireEvent.changeText(screen.getByTestId('session-name-input'), '   ');
    expect(screen.getByTestId('session-name-error')).toHaveTextContent(
      PROGRAM_ERRORS.sessionNameRequired
    );

    await fireEvent.press(screen.getByTestId('save-session-button'));
    expect(stateStore.getState().programs[0].sessions[0].name).toBe('Séance A');
    expect(onClose).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByTestId('session-name-input'), 'séance b');
    expect(screen.getByTestId('session-name-error')).toHaveTextContent(
      PROGRAM_ERRORS.sessionNameDuplicate
    );

    await fireEvent.press(screen.getByTestId('save-session-button'));
    expect(stateStore.getState().programs[0].sessions[0].name).toBe('Séance A');
    expect(onClose).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByTestId('session-name-input'), '  Jambes  ');
    expect(screen.queryByTestId('session-name-error')).toBeNull();
    await fireEvent.press(screen.getByTestId('save-session-button'));

    expect(stateStore.getState().programs[0].sessions[0].name).toBe('Jambes');
    expect(screen.getByText('Séance enregistrée')).toBeOnTheScreen();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);
  });

  it('ajoute plusieurs exercices depuis la feuille avec recherche accents, filtres, doublons et fallback', async () => {
    const programId = seedProgram();
    seedExercises(programId, ['pompes']);
    await renderEditor(programId);

    expect(screen.getByTestId('editor-exercise-image-ex-1')).toBeOnTheScreen();
    expect(screen.getByText('4 × 8-15 · repos 90 s')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('add-exercise-button'));
    expect(screen.getByTestId('exercise-picker')).toBeOnTheScreen();

    const pompesOption = screen.getByTestId('exercise-option-pompes');
    expect(pompesOption.props.accessibilityState).toEqual({ checked: false, disabled: true });
    expect(within(pompesOption).getByText('Déjà dans la séance')).toBeOnTheScreen();
    await fireEvent.press(pompesOption);
    expect(screen.getByTestId('exercise-picker-selection-count')).toHaveTextContent(
      'Aucun exercice sélectionné'
    );

    await fireEvent.changeText(screen.getByTestId('exercise-picker-search'), 'elevation');
    expect(screen.getByTestId('exercise-option-mollets')).toBeOnTheScreen();
    expect(screen.getByTestId('exercise-option-elevations-laterales')).toBeOnTheScreen();
    expect(screen.queryByTestId('exercise-option-pompes')).toBeNull();

    await fireEvent.press(screen.getByTestId('exercise-picker-muscle-mollets'));
    expect(screen.getByTestId('exercise-option-mollets')).toBeOnTheScreen();
    expect(screen.queryByTestId('exercise-option-elevations-laterales')).toBeNull();
    await fireEvent.press(screen.getByTestId('exercise-picker-muscle-mollets'));

    await fireEvent.press(screen.getByTestId('exercise-option-mollets'));
    await fireEvent.press(screen.getByTestId('exercise-option-elevations-laterales'));
    expect(screen.getByTestId('exercise-picker-selection-count')).toHaveTextContent(
      '2 exercices sélectionnés'
    );
    expect(screen.getByTestId('exercise-picker-confirm')).toHaveTextContent('Ajouter 2 exercices');

    await fireEvent.changeText(screen.getByTestId('exercise-picker-search'), 'zzzz');
    expect(screen.getByTestId('exercise-picker-empty')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('exercise-picker-empty-clear'));
    expect(screen.getByTestId('exercise-picker-search').props.value).toBe('');
    expect(screen.getByTestId('exercise-picker-result-count')).toHaveTextContent(
      `${CATALOG.length} exercices`
    );

    await fireEvent.press(screen.getByTestId('exercise-picker-confirm'));
    expect(screen.queryByTestId('exercise-picker')).toBeNull();

    expect(screen.getByTestId('session-editor-summary')).toHaveTextContent(
      '3 exercices · 10 séries'
    );
    const mollets = findCatalogExercise('mollets');
    const laterales = findCatalogExercise('elevations-laterales');
    expect(screen.getByTestId('editor-exercise-ex-2')).toBeOnTheScreen();
    expect(screen.getByTestId('editor-exercise-ex-3')).toBeOnTheScreen();
    expect(screen.getByTestId('exercise-summary-ex-2')).toHaveTextContent(
      `${mollets?.sets} × ${mollets?.reps} · repos ${mollets?.rest} s`
    );
    expect(screen.getByTestId('exercise-summary-ex-3')).toHaveTextContent(
      `${laterales?.sets} × ${laterales?.reps} · repos ${laterales?.rest} s`
    );

    await fireEvent.press(screen.getByTestId('add-exercise-button'));
    expect(screen.getByTestId('exercise-option-mollets').props.accessibilityState).toEqual({
      checked: false,
      disabled: true,
    });
    await fireEvent.changeText(screen.getByTestId('exercise-picker-search'), 'burpees');
    await fireEvent.press(screen.getByTestId('exercise-option-burpees'));
    expect(screen.getByTestId('exercise-picker-confirm')).toHaveTextContent('Ajouter 1 exercice');
    await fireEvent.press(screen.getByTestId('exercise-picker-confirm'));
    expect(screen.getByTestId('editor-exercise-image-ex-4')).toBeOnTheScreen();
    expect(screen.queryByTestId('editor-exercise-fallback-ex-4')).toBeNull();

    await fireEvent.press(screen.getByTestId('save-session-button'));
    expect(
      stateStore.getState().programs[0].sessions[0].exercises.map((row) => row.exerciseId)
    ).toEqual(['pompes', 'mollets', 'elevations-laterales', 'burpees']);
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);
  });

  it('retire, annule le retrait, réordonne et borne les réglages', async () => {
    const programId = seedProgram();
    seedExercises(programId, ['pompes', 'squat']);
    const { onClose } = await renderEditor(programId);

    expect(screen.getByTestId('move-up-exercise-ex-1').props.accessibilityState).toEqual({
      disabled: true,
    });
    expect(screen.getByTestId('move-down-exercise-ex-2').props.accessibilityState).toEqual({
      disabled: true,
    });

    await fireEvent.press(screen.getByTestId('move-down-exercise-ex-1'));
    await fireEvent.press(screen.getByTestId('remove-exercise-ex-2'));
    expect(screen.queryByTestId('editor-exercise-ex-2')).toBeNull();
    expect(screen.getByTestId('removed-exercise-banner')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('undo-remove-exercise'));
    expect(screen.getByTestId('editor-exercise-ex-2')).toBeOnTheScreen();
    expect(screen.queryByTestId('removed-exercise-banner')).toBeNull();

    await fireEvent.press(screen.getByTestId('remove-exercise-ex-2'));
    await fireEvent.changeText(screen.getByTestId('sets-input-ex-1'), '0');
    expect(screen.getByTestId('sets-error-ex-1')).toHaveTextContent(
      PROGRAM_ERRORS.exerciseSetsOutOfRange
    );
    await fireEvent.press(screen.getByTestId('save-session-button'));
    expect(onClose).not.toHaveBeenCalled();
    expect(stateStore.getState().programs[0].sessions[0].exercises).toHaveLength(2);

    await fireEvent.changeText(screen.getByTestId('sets-input-ex-1'), '11');
    expect(screen.getByTestId('sets-error-ex-1')).toHaveTextContent(
      PROGRAM_ERRORS.exerciseSetsOutOfRange
    );
    await fireEvent.changeText(screen.getByTestId('sets-input-ex-1'), '5');
    expect(screen.queryByTestId('sets-error-ex-1')).toBeNull();

    await fireEvent.changeText(screen.getByTestId('reps-input-ex-1'), '   ');
    expect(screen.getByTestId('reps-error-ex-1')).toHaveTextContent(
      PROGRAM_ERRORS.exerciseRepsRequired
    );
    await fireEvent.changeText(screen.getByTestId('reps-input-ex-1'), ' 8-10 ');
    expect(screen.queryByTestId('reps-error-ex-1')).toBeNull();

    await fireEvent.changeText(screen.getByTestId('rest-input-ex-1'), '301');
    expect(screen.getByTestId('rest-error-ex-1')).toHaveTextContent(
      PROGRAM_ERRORS.exerciseRestOutOfRange
    );
    await fireEvent.changeText(screen.getByTestId('rest-input-ex-1'), '90');
    await fireEvent.press(screen.getByTestId('rest-increment-ex-1'));
    expect(screen.getByTestId('rest-input-ex-1').props.value).toBe('105');
    await fireEvent.press(screen.getByTestId('rest-decrement-ex-1'));
    expect(screen.getByTestId('rest-input-ex-1').props.value).toBe('90');

    await fireEvent.press(screen.getByTestId('rest-decrement-ex-1'));
    expect(screen.getByTestId('rest-input-ex-1').props.value).toBe('75');

    await fireEvent.press(screen.getByTestId('save-session-button'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(
      stateStore.getState().programs[0].sessions[0].exercises.map((row) => row.exerciseId)
    ).toEqual(['pompes']);
    expect(stateStore.getState().programs[0].sessions[0].exercises[0]).toEqual({
      id: 'ex-1',
      exerciseId: 'pompes',
      sets: 5,
      reps: '8-10',
      rest: 75,
    });
    expect(screen.getByText('Séance enregistrée')).toBeOnTheScreen();
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);
  });

  it('remplace un exercice et bloque un exercice retiré du catalogue', async () => {
    const programId = seedProgram();
    seedExercises(programId, ['pompes']);
    const { onClose } = await renderEditor(programId);

    await fireEvent.press(screen.getByTestId('replace-exercise-ex-1'));
    expect(screen.getByRole('header', { name: 'Remplacer l’exercice' })).toBeOnTheScreen();
    expect(screen.getByTestId('exercise-option-pompes').props.accessibilityRole).toBe('radio');
    expect(screen.getByTestId('exercise-option-pompes').props.accessibilityState).toEqual({
      checked: false,
      disabled: true,
    });
    await fireEvent.changeText(screen.getByTestId('exercise-picker-search'), 'burpees');
    await fireEvent.press(screen.getByTestId('exercise-option-burpees'));
    expect(screen.getByTestId('exercise-picker-confirm')).toHaveTextContent(
      'Remplacer par cet exercice'
    );
    await fireEvent.press(screen.getByTestId('exercise-picker-confirm'));
    expect(screen.getByTestId('editor-exercise-image-ex-1')).toBeOnTheScreen();
    expect(screen.queryByTestId('editor-exercise-fallback-ex-1')).toBeNull();
    expect(screen.getByTestId('exercise-summary-ex-1')).toHaveTextContent('4 × 8-15 · repos 90 s');

    await fireEvent.press(screen.getByTestId('save-session-button'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(stateStore.getState().programs[0].sessions[0].exercises[0].exerciseId).toBe('burpees');

    await screen.unmount();
    await resetStore();
    const secondProgramId = seedProgram();
    stateStore.setState((current) => ({
      ...current,
      programs: current.programs.map((program) =>
        program.id === secondProgramId
          ? {
              ...program,
              sessions: [
                {
                  ...program.sessions[0],
                  exercises: [{ id: 'ex-1', exerciseId: 'inconnu', sets: 3, reps: '10', rest: 60 }],
                },
              ],
            }
          : program
      ),
    }));
    const second = await renderEditor(secondProgramId);
    expect(screen.getByText('Exercice retiré du catalogue')).toBeOnTheScreen();
    expect(screen.getByTestId('unknown-exercise-ex-1')).toHaveTextContent(
      'Retire-le ou remplace-le pour pouvoir enregistrer.'
    );
    await fireEvent.press(screen.getByTestId('save-session-button'));
    expect(screen.getByTestId('session-editor-error')).toHaveTextContent(
      PROGRAM_ERRORS.exerciseCatalogNotFound
    );
    expect(second.onClose).not.toHaveBeenCalled();
    expect(stateStore.getState().programs[0].sessions[0].exercises[0].exerciseId).toBe('inconnu');
  });

  it('demande confirmation avant de quitter avec des modifications non enregistrées', async () => {
    const programId = seedProgram();
    seedExercises(programId, ['pompes']);
    const first = await renderEditor(programId);

    await fireEvent.press(screen.getByTestId('cancel-session-edit'));
    expect(screen.queryByTestId('exit-confirm-dialog')).toBeNull();
    expect(first.onClose).toHaveBeenCalledTimes(1);

    await screen.unmount();
    await resetStore();
    const secondProgramId = seedProgram();
    seedExercises(secondProgramId, ['pompes']);
    const second = await renderEditor(secondProgramId);
    await fireEvent.changeText(screen.getByTestId('reps-input-ex-1'), '12');
    await fireEvent.press(screen.getByTestId('cancel-session-edit'));
    expect(screen.getByTestId('exit-confirm-dialog')).toBeOnTheScreen();
    expect(
      screen.getByRole('header', { name: 'Modifications non enregistrées' })
    ).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('exit-confirm-dialog-continue'));
    expect(screen.queryByTestId('exit-confirm-dialog')).toBeNull();
    expect(screen.getByTestId('reps-input-ex-1').props.value).toBe('12');
    expect(second.onClose).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('cancel-session-edit'));
    await fireEvent.press(screen.getByTestId('exit-confirm-dialog-discard'));
    expect(second.onClose).toHaveBeenCalledTimes(1);
    expect(stateStore.getState().programs[0].sessions[0].exercises[0].reps).toBe('8-15');

    await screen.unmount();
    await resetStore();
    const thirdProgramId = seedProgram();
    seedExercises(thirdProgramId, ['pompes']);
    const third = await renderEditor(thirdProgramId);
    await fireEvent.changeText(screen.getByTestId('reps-input-ex-1'), '12');
    await fireEvent.press(screen.getByTestId('cancel-session-edit'));
    await fireEvent.press(screen.getByTestId('exit-confirm-dialog-save'));
    expect(third.onClose).toHaveBeenCalledTimes(1);
    expect(stateStore.getState().programs[0].sessions[0].exercises[0].reps).toBe('12');
    expect(screen.getByText('Séance enregistrée')).toBeOnTheScreen();
  });

  it('bloque l’ajout au-delà de 15 exercices et affiche les états limites', async () => {
    const programId = seedProgram();
    const fullExercises = Array.from({ length: MAX_EXERCISES_PER_SESSION }, (_, index) => ({
      id: `ex-${index + 1}`,
      exerciseId: CATALOG[index]?.id ?? 'pompes',
      sets: 3,
      reps: '10',
      rest: 60,
    }));
    stateStore.setState((current) => ({
      ...current,
      programs: current.programs.map((program) =>
        program.id === programId
          ? {
              ...program,
              sessions: [{ ...program.sessions[0], exercises: fullExercises }],
            }
          : program
      ),
    }));
    const { onClose } = await renderEditor(programId);

    expect(screen.getByTestId('add-exercise-button').props.accessibilityState).toEqual({
      disabled: true,
    });
    expect(screen.getByTestId('max-exercises-note')).toHaveTextContent(
      `Limite de ${MAX_EXERCISES_PER_SESSION} exercices par séance atteinte.`
    );
    await fireEvent.press(screen.getByTestId('save-session-button'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(stateStore.getState().programs[0].sessions[0].exercises).toHaveLength(
      MAX_EXERCISES_PER_SESSION
    );
  });

  it('affiche les états lecture seule et séance introuvable', async () => {
    await renderEditor('full-body-maison', 'A');
    expect(screen.getByTestId('session-editor-readonly')).toBeOnTheScreen();
    expect(screen.queryByTestId('save-session-button')).toBeNull();
    await screen.unmount();

    const programId = seedProgram();
    await renderEditor(programId, 'absente');
    expect(screen.getByTestId('session-editor-not-found')).toBeOnTheScreen();
    await screen.unmount();
    expect(selectProgramSession(programId, 'session-1').ok).toBe(true);
  });

  it('limite la sélection au nombre de places restantes et garde la feuille ouverte si refusée', async () => {
    const programId = seedProgram();
    const existingIds = CATALOG.slice(0, MAX_EXERCISES_PER_SESSION - 1).map(
      (exercise) => exercise.id
    );
    seedExercises(programId, existingIds);
    const available = CATALOG.filter((exercise) => !existingIds.includes(exercise.id));
    const first = available[0];
    const second = available[1];
    if (!first || !second) throw new Error('Deux exercices disponibles attendus');

    await renderEditor(programId);
    await fireEvent.press(screen.getByTestId('add-exercise-button'));
    expect(screen.getByTestId('exercise-picker-remaining')).toHaveTextContent('1 place restante');

    await fireEvent.press(screen.getByTestId(`exercise-option-${first.id}`));
    expect(screen.getByTestId('exercise-picker-remaining')).toHaveTextContent('0 place restante');
    const blocked = screen.getByTestId(`exercise-option-${second.id}`);
    expect(blocked.props.accessibilityState).toEqual({ checked: false, disabled: true });
    expect(within(blocked).getByText('Limite atteinte')).toBeOnTheScreen();
    await fireEvent.press(blocked);
    expect(screen.getByTestId('exercise-picker-selection-count')).toHaveTextContent(
      '1 exercice sélectionné'
    );

    await fireEvent.press(screen.getByTestId('exercise-picker-confirm'));
    expect(screen.queryByTestId('exercise-picker')).toBeNull();
    expect(screen.getByTestId('session-editor-summary')).toHaveTextContent(
      new RegExp(`^${MAX_EXERCISES_PER_SESSION} exercices`)
    );
    await screen.unmount();

    const onAdd = jest.fn(() => false);
    const onClose = jest.fn();
    await render(
      <ThemeProvider>
        <ExercisePickerSheet
          visible
          existingExerciseIds={[]}
          remainingSlots={2}
          onAdd={onAdd}
          onClose={onClose}
        />
      </ThemeProvider>
    );
    await fireEvent.press(screen.getByTestId('exercise-option-pompes'));
    await fireEvent.press(screen.getByTestId('exercise-picker-confirm'));
    expect(onAdd).toHaveBeenCalledWith(['pompes']);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('exercise-picker')).toBeOnTheScreen();
  });

  it('enregistre sans modifier le nom d’une séance dupliquée deux fois', async () => {
    const programId = seedProgram();
    seedExercises(programId, ['pompes']);
    expect(duplicateCustomProgramSession(programId, 'session-1', NOW + 3000).ok).toBe(true);
    expect(duplicateCustomProgramSession(programId, 'session-1', NOW + 4000).ok).toBe(true);
    const copy = stateStore.getState().programs[0].sessions[1];
    expect(copy.name).toBe('Séance A (copie 2)');

    const { onClose } = await renderEditor(programId, copy.id);
    expect(screen.getByTestId('session-name-input').props.value).toBe('Séance A (copie 2)');
    expect(screen.queryByTestId('session-name-error')).toBeNull();
    await fireEvent.press(screen.getByTestId('save-session-button'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(stateStore.getState().programs[0].sessions.map((session) => session.name)).toContain(
      'Séance A (copie 2)'
    );
  });

  it('gère le retour Android et l’échec d’enregistrement depuis la confirmation de sortie', async () => {
    const programId = seedProgram();
    seedExercises(programId, ['pompes']);
    type BackHandlerEvent = Parameters<Parameters<typeof BackHandler.addEventListener>[1]>[0];
    let backHandler: ((event: BackHandlerEvent) => boolean | undefined) | null = null;
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
      backHandler = handler;
      return { remove: jest.fn() };
    });
    const announceSpy = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => {});

    const { onClose } = await renderEditor(programId);
    await fireEvent.changeText(screen.getByTestId('reps-input-ex-1'), '12');
    await fireEvent.changeText(screen.getByTestId('sets-input-ex-1'), '0');

    let handled: boolean | undefined = false;
    await act(async () => {
      handled = backHandler?.({ type: 'hardwareBackPress', timeStamp: 0 });
    });
    expect(handled).toBe(true);
    expect(screen.getByTestId('exit-confirm-dialog')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('exit-confirm-dialog-save'));
    expect(screen.queryByTestId('exit-confirm-dialog')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('session-editor-error')).toHaveTextContent(
      PROGRAM_ERRORS.exerciseSetsOutOfRange
    );
    expect(announceSpy).toHaveBeenCalledWith(PROGRAM_ERRORS.exerciseSetsOutOfRange);
    expect(stateStore.getState().programs[0].sessions[0].exercises[0].reps).toBe('8-15');
  });

  it('place le focus clavier sur le premier champ invalide à l’enregistrement', async () => {
    const programId = seedProgram();
    seedExercises(programId, ['pompes', 'squat']);
    const focusSpy = jest.spyOn(TextInput.prototype, 'focus');
    const announceSpy = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => {});
    const { onClose } = await renderEditor(programId);

    await fireEvent.changeText(screen.getByTestId('rest-input-ex-2'), '301');
    await fireEvent.press(screen.getByTestId('save-session-button'));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('session-editor-error')).toHaveTextContent(
      PROGRAM_ERRORS.exerciseRestOutOfRange
    );
    expect(announceSpy).toHaveBeenCalledWith(PROGRAM_ERRORS.exerciseRestOutOfRange);
    expect(focusSpy).toHaveBeenCalled();
    focusSpy.mockRestore();
  });
});
