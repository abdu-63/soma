import { fireEvent, render, screen, within } from '@testing-library/react-native';

import {
  MAX_PROGRAM_NAME_LENGTH,
  PRESET_PROGRAM_ID,
  PROGRAM_ERRORS,
  appStateSchema,
  defaultAppState,
} from '@/domain';
import { hideToast } from '@/player/notices';
import { ProgramDetailScreen, ProgramsScreen, SeancesScreen } from '@/screens';
import {
  addCustomProgramSession,
  createCustomProgram,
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

function seedCustomProgram(name = 'Maison', withSecondSession = true): string {
  const created = createCustomProgram(name, NOW);
  if (!created.ok || !created.program) throw new Error('Création de programme attendue');
  if (withSecondSession) {
    const added = addCustomProgramSession(created.program.id, NOW + 1000);
    if (!added.ok) throw new Error('Ajout de séance attendu');
  }
  return created.program.id;
}

async function renderPrograms(onOpenProgram = jest.fn(), onBack = jest.fn()) {
  await render(
    <ThemeProvider>
      <ProgramsScreen onOpenProgram={onOpenProgram} onBack={onBack} />
    </ThemeProvider>
  );
  return { onOpenProgram, onBack };
}

async function renderDetail(
  programId: string,
  handlers: {
    onBack?: () => void;
    onStartSession?: (sessionId: string) => void;
    onEditSession?: (sessionId: string) => void;
  } = {}
) {
  await render(
    <ThemeProvider>
      <ProgramDetailScreen
        programId={programId}
        onBack={handlers.onBack}
        onStartSession={handlers.onStartSession}
        onEditSession={handlers.onEditSession}
      />
    </ThemeProvider>
  );
}

describe('ProgramsScreen', () => {
  beforeEach(async () => {
    await resetStore();
  });

  it('affiche le Push / Pull maison en tête, l’état vide et les actions autorisées', async () => {
    const { onOpenProgram } = await renderPrograms();

    expect(screen.getByRole('header', { name: 'Programmes' })).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Programmes prédéfinis' })).toBeOnTheScreen();
    expect(screen.getByText('PPL salle')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Mes programmes' })).toBeOnTheScreen();
    expect(screen.getByText('Push / Pull maison')).toBeOnTheScreen();
    expect(screen.getAllByText('Prédéfini')).toHaveLength(2);
    expect(screen.getByText('4 séances · 27 exercices · 86 séries')).toBeOnTheScreen();
    expect(screen.getByTestId('custom-programs-empty')).toBeOnTheScreen();
    expect(screen.getByText('Aucun programme personnalisé')).toBeOnTheScreen();

    expect(screen.getByTestId('duplicate-program-full-body-maison')).toBeOnTheScreen();
    expect(screen.queryByTestId('rename-program-full-body-maison')).toBeNull();
    expect(screen.queryByTestId('delete-program-full-body-maison')).toBeNull();

    await fireEvent.press(screen.getByTestId('open-program-full-body-maison'));
    expect(onOpenProgram).toHaveBeenCalledWith(PRESET_PROGRAM_ID);
  });

  it('crée un programme avec nom pré-rempli et validation française', async () => {
    await renderPrograms();

    await fireEvent.press(screen.getByTestId('create-program-button'));
    const dialog = screen.getByTestId('create-program-dialog');
    expect(dialog).toBeOnTheScreen();
    expect(screen.getByTestId('create-program-dialog-input').props.value).toBe('Nouveau programme');

    await fireEvent.changeText(screen.getByTestId('create-program-dialog-input'), '   ');
    await fireEvent.press(screen.getByTestId('create-program-dialog-confirm'));
    expect(screen.getByTestId('create-program-dialog-error')).toHaveTextContent(
      PROGRAM_ERRORS.programNameRequired
    );
    expect(stateStore.getState().programs).toHaveLength(0);

    await fireEvent.changeText(
      screen.getByTestId('create-program-dialog-input'),
      'x'.repeat(MAX_PROGRAM_NAME_LENGTH + 1)
    );
    await fireEvent.press(screen.getByTestId('create-program-dialog-confirm'));
    expect(screen.getByTestId('create-program-dialog-error')).toHaveTextContent(
      PROGRAM_ERRORS.programNameTooLong
    );
    expect(stateStore.getState().programs).toHaveLength(0);

    await fireEvent.changeText(screen.getByTestId('create-program-dialog-input'), 'Haut du corps');
    await fireEvent.press(screen.getByTestId('create-program-dialog-confirm'));

    expect(screen.queryByTestId('create-program-dialog')).toBeNull();
    expect(screen.getByText('Programme créé')).toBeOnTheScreen();
    expect(stateStore.getState().programs).toHaveLength(1);
    expect(stateStore.getState().programs[0]).toMatchObject({
      name: 'Haut du corps',
      sessions: [{ id: 'session-1', name: 'Séance A', exercises: [] }],
    });
    expect(screen.getByLabelText(/^Ouvrir Haut du corps/)).toBeOnTheScreen();
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);
  });

  it('duplique le programme prédéfini en copie locale', async () => {
    await renderPrograms();

    await fireEvent.press(screen.getByTestId('duplicate-program-full-body-maison'));

    expect(screen.getByText('Programme dupliqué')).toBeOnTheScreen();
    expect(stateStore.getState().programs).toHaveLength(1);
    const copy = stateStore.getState().programs[0];
    expect(copy.name).toBe('Push / Pull maison (copie)');
    expect(copy.sessions.map((session) => session.exercises.length)).toEqual([7, 7, 7, 6]);
    expect(screen.getByText('Push / Pull maison (copie)')).toBeOnTheScreen();
  });

  it('renomme et supprime un programme avec confirmation', async () => {
    const programId = seedCustomProgram('Bras');
    await renderPrograms();

    await fireEvent.press(screen.getByTestId(`rename-program-${programId}`));
    expect(screen.getByTestId('rename-program-dialog-input').props.value).toBe('Bras');
    await fireEvent.changeText(screen.getByTestId('rename-program-dialog-input'), 'Dos');
    await fireEvent.press(screen.getByTestId('rename-program-dialog-confirm'));

    expect(screen.queryByTestId('rename-program-dialog')).toBeNull();
    expect(screen.getByText('Programme renommé')).toBeOnTheScreen();
    expect(stateStore.getState().programs[0].name).toBe('Dos');
    expect(screen.getByLabelText(/^Ouvrir Dos/)).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId(`delete-program-${programId}`));
    expect(screen.getByText('Supprimer « Dos » ?')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('delete-program-dialog-cancel'));
    expect(screen.queryByTestId('delete-program-dialog')).toBeNull();
    expect(stateStore.getState().programs).toHaveLength(1);

    await fireEvent.press(screen.getByTestId(`delete-program-${programId}`));
    await fireEvent.press(screen.getByTestId('delete-program-dialog-confirm'));

    expect(screen.getByText('Programme supprimé')).toBeOnTheScreen();
    expect(stateStore.getState().programs).toEqual([]);
    expect(screen.getByTestId('custom-programs-empty')).toBeOnTheScreen();
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);
  });

  it('réordonne les programmes personnalisés avec des boutons bornés', async () => {
    const createdPrograms = ['Alpha', 'Bravo', 'Charlie'].map((name, index) => {
      const created = createCustomProgram(name, NOW + index);
      if (!created.ok || !created.program) throw new Error('Création de programme attendue');
      return created.program;
    });
    const [alpha, bravo, charlie] = createdPrograms;
    await renderPrograms();

    expect(screen.queryByTestId(`move-up-program-${PRESET_PROGRAM_ID}`)).toBeNull();
    expect(screen.queryByTestId(`move-down-program-${PRESET_PROGRAM_ID}`)).toBeNull();
    expect(screen.getByTestId(`move-up-program-${alpha.id}`).props.accessibilityState).toEqual({
      disabled: true,
    });
    expect(screen.getByTestId(`move-down-program-${bravo.id}`).props.accessibilityState).toEqual({
      disabled: false,
    });
    expect(screen.getByTestId(`move-down-program-${charlie.id}`).props.accessibilityState).toEqual({
      disabled: true,
    });
    expect(
      screen.getAllByLabelText(/^Ouvrir /).map((node) => node.props.accessibilityLabel)
    ).toEqual([
      'Ouvrir Push / Pull maison, Prédéfini, 4 séances · 27 exercices · 86 séries',
      'Ouvrir PPL salle, Prédéfini, 6 séances · 39 exercices · 125 séries',
      'Ouvrir Alpha, Personnalisé, 1 séance · 0 exercice · 0 série',
      'Ouvrir Bravo, Personnalisé, 1 séance · 0 exercice · 0 série',
      'Ouvrir Charlie, Personnalisé, 1 séance · 0 exercice · 0 série',
    ]);

    await fireEvent.press(screen.getByTestId(`move-down-program-${alpha.id}`));
    expect(stateStore.getState().programs.map((program) => program.name)).toEqual([
      'Bravo',
      'Alpha',
      'Charlie',
    ]);
    expect(screen.getByText('Ordre des programmes mis à jour')).toBeOnTheScreen();
    expect(
      screen.getAllByLabelText(/^Ouvrir /).map((node) => node.props.accessibilityLabel)
    ).toEqual([
      'Ouvrir Push / Pull maison, Prédéfini, 4 séances · 27 exercices · 86 séries',
      'Ouvrir PPL salle, Prédéfini, 6 séances · 39 exercices · 125 séries',
      'Ouvrir Bravo, Personnalisé, 1 séance · 0 exercice · 0 série',
      'Ouvrir Alpha, Personnalisé, 1 séance · 0 exercice · 0 série',
      'Ouvrir Charlie, Personnalisé, 1 séance · 0 exercice · 0 série',
    ]);
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);
  });
});

describe('ProgramDetailScreen', () => {
  beforeEach(async () => {
    await resetStore();
  });

  it('affiche le programme prédéfini, le duplique et démarre une séance Push / Pull', async () => {
    const onBack = jest.fn();
    const onStartSession = jest.fn();
    await renderDetail(PRESET_PROGRAM_ID, { onBack, onStartSession });

    expect(screen.getByRole('header', { name: 'Push / Pull maison' })).toBeOnTheScreen();
    expect(screen.getByText('Programme prédéfini')).toBeOnTheScreen();
    expect(screen.getByTestId('program-summary')).toHaveTextContent(
      '4 séances · 27 exercices · 86 séries'
    );
    const sessionA = screen.getByTestId('session-card-A');
    const sessionB = screen.getByTestId('session-card-B');
    const sessionC = screen.getByTestId('session-card-C');
    const sessionD = screen.getByTestId('session-card-D');
    expect(within(sessionA).getByText('7 exercices')).toBeOnTheScreen();
    expect(within(sessionB).getByText('7 exercices')).toBeOnTheScreen();
    expect(within(sessionC).getByText('7 exercices')).toBeOnTheScreen();
    expect(within(sessionD).getByText('6 exercices')).toBeOnTheScreen();
    expect(screen.getByText('Pompes')).toBeOnTheScreen();
    expect(screen.queryByTestId('rename-program-detail-button')).toBeNull();
    expect(screen.queryByTestId('delete-program-detail-button')).toBeNull();
    expect(screen.getByTestId('edit-session-A').props.accessibilityState).toEqual({
      disabled: true,
    });
    expect(
      screen.getAllByText(
        'Programme prédéfini en lecture seule : duplique-le pour modifier ses séances.'
      )
    ).toHaveLength(4);

    await fireEvent.press(screen.getByTestId('duplicate-program-detail-button'));
    expect(screen.getByText('Programme dupliqué')).toBeOnTheScreen();
    expect(stateStore.getState().programs[0].name).toBe('Push / Pull maison (copie)');

    await fireEvent.press(screen.getByTestId('start-session-A'));
    expect(stateStore.getState().active?.session).toBe('A');
    expect(onStartSession).toHaveBeenCalledWith('A');
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);
  });

  it('affiche un programme personnalisé, ouvre l’éditeur et sélectionne une séance', async () => {
    const programId = seedCustomProgram('Maison');
    const onEditSession = jest.fn();
    await renderDetail(programId, { onEditSession });

    expect(screen.getByRole('header', { name: 'Maison' })).toBeOnTheScreen();
    expect(screen.getByText('Programme personnalisé')).toBeOnTheScreen();
    expect(screen.getByTestId('program-summary')).toHaveTextContent(
      '2 séances · 0 exercice · 0 série'
    );
    expect(screen.getByTestId('empty-session-session-1')).toBeOnTheScreen();
    expect(screen.getByTestId('edit-session-session-1').props.accessibilityState).toEqual({
      disabled: false,
    });
    expect(screen.getByTestId('start-custom-session-session-1').props.accessibilityState).toEqual({
      disabled: true,
    });
    expect(
      screen.getAllByText('Ajoute au moins un exercice pour commencer cette séance.')
    ).toHaveLength(2);
    expect(screen.queryByText(/lot P2\.4/)).toBeNull();
    expect(screen.queryByText('Édition des exercices : prochainement (lot P2.3).')).toBeNull();

    await fireEvent.press(screen.getByTestId('edit-session-session-1'));
    expect(onEditSession).toHaveBeenCalledWith('session-1');

    await fireEvent.press(screen.getByTestId('select-session-session-2'));

    expect(screen.getByText('Séance sélectionnée')).toBeOnTheScreen();
    expect(stateStore.getState()).toMatchObject({
      selectedProgramId: programId,
      selectedProgramSessionId: 'session-2',
    });
    expect(screen.getByTestId('selected-badge-session-2')).toBeOnTheScreen();
    expect(screen.getByTestId('select-session-session-2').props.accessibilityState).toEqual({
      disabled: true,
    });
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);
  });

  it('réordonne, duplique, ajoute et supprime les séances avec confirmation', async () => {
    const programId = seedCustomProgram('Maison', false);
    await renderDetail(programId);

    expect(screen.getByTestId('delete-session-session-1').props.accessibilityState).toEqual({
      disabled: true,
    });

    await fireEvent.press(screen.getByTestId('add-session-button'));
    expect(stateStore.getState().programs[0].sessions.map((s) => s.id)).toEqual([
      'session-1',
      'session-2',
    ]);
    expect(screen.getByText('Séance ajoutée')).toBeOnTheScreen();

    expect(screen.getByTestId('move-up-session-session-1').props.accessibilityState).toEqual({
      disabled: true,
    });
    expect(screen.getByTestId('move-down-session-session-2').props.accessibilityState).toEqual({
      disabled: true,
    });

    await fireEvent.press(screen.getByTestId('move-down-session-session-1'));
    expect(stateStore.getState().programs[0].sessions.map((s) => s.id)).toEqual([
      'session-2',
      'session-1',
    ]);
    expect(screen.getByText('Ordre des séances mis à jour')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('move-up-session-session-1'));
    expect(stateStore.getState().programs[0].sessions.map((s) => s.id)).toEqual([
      'session-1',
      'session-2',
    ]);

    await fireEvent.press(screen.getByTestId('duplicate-session-session-1'));
    expect(stateStore.getState().programs[0].sessions.map((s) => s.id)).toEqual([
      'session-1',
      'session-3',
      'session-2',
    ]);
    expect(screen.getByText('Séance A (copie)')).toBeOnTheScreen();
    expect(screen.getByText('Séance dupliquée')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('delete-session-session-2'));
    expect(screen.getByText('Supprimer « Séance B » ?')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('delete-session-dialog-cancel'));
    expect(stateStore.getState().programs[0].sessions).toHaveLength(3);

    await fireEvent.press(screen.getByTestId('delete-session-session-2'));
    await fireEvent.press(screen.getByTestId('delete-session-dialog-confirm'));
    expect(stateStore.getState().programs[0].sessions.map((s) => s.id)).toEqual([
      'session-1',
      'session-3',
    ]);
    expect(screen.getByText('Séance supprimée')).toBeOnTheScreen();
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);
  });

  it('renomme puis supprime le programme et revient à la liste', async () => {
    const programId = seedCustomProgram('Maison');
    expect(selectProgramSession(programId, 'session-1').ok).toBe(true);
    const onBack = jest.fn();
    await renderDetail(programId, { onBack });

    await fireEvent.press(screen.getByTestId('rename-program-detail-button'));
    await fireEvent.changeText(screen.getByTestId('rename-program-dialog-input'), 'Jambes');
    await fireEvent.press(screen.getByTestId('rename-program-dialog-confirm'));

    expect(screen.getByRole('header', { name: 'Jambes' })).toBeOnTheScreen();
    expect(stateStore.getState().programs[0].name).toBe('Jambes');

    await fireEvent.press(screen.getByTestId('delete-program-detail-button'));
    expect(screen.getByText('Supprimer « Jambes » ?')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('delete-program-dialog-confirm'));

    expect(onBack).toHaveBeenCalled();
    expect(stateStore.getState().programs).toEqual([]);
    expect(stateStore.getState().selectedProgramId).toBe(PRESET_PROGRAM_ID);
    expect(stateStore.getState().selectedProgramSessionId).toBeNull();
    expect(screen.getByText('Programme supprimé')).toBeOnTheScreen();
    expect(await screen.findByTestId('program-not-found')).toBeOnTheScreen();
  });

  it('affiche un état propre si le programme n’existe pas', async () => {
    const onBack = jest.fn();
    await renderDetail('inconnu', { onBack });

    expect(screen.getByText('Programme introuvable')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('program-not-found-back'));
    expect(onBack).toHaveBeenCalled();
  });

  it('indique la séance active à reprendre et désactive les autres', async () => {
    const onStartSession = jest.fn();
    await renderDetail(PRESET_PROGRAM_ID, { onStartSession });

    await fireEvent.press(screen.getByTestId('start-session-B'));
    expect(onStartSession).toHaveBeenLastCalledWith('B');
    expect(screen.getByTestId('start-session-B')).toHaveTextContent('Reprendre Pull A');
    expect(screen.getByTestId('start-session-B').props.accessibilityState).toEqual({
      disabled: false,
    });
    expect(screen.getByTestId('start-session-A')).toHaveTextContent('Commencer Push A');
    expect(screen.getByTestId('start-session-A').props.accessibilityState).toEqual({
      disabled: true,
    });

    await fireEvent.press(screen.getByTestId('start-session-A'));
    expect(onStartSession).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId('start-session-B'));
    expect(onStartSession).toHaveBeenCalledTimes(2);
  });
});

describe('Sélection de programme depuis l’écran Séances', () => {
  beforeEach(async () => {
    await resetStore();
  });

  it('ouvre les programmes depuis Séances', async () => {
    const onOpenPrograms = jest.fn();
    await render(
      <ThemeProvider>
        <SeancesScreen onOpenPrograms={onOpenPrograms} />
      </ThemeProvider>
    );

    expect(screen.getByRole('button', { name: 'Programmes' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('open-programs-button'));
    expect(onOpenPrograms).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('hero-title')).toHaveTextContent('Push A');
  });

  it('affiche la séance personnalisée sélectionnée et permet de revenir au prédéfini', async () => {
    const programId = seedCustomProgram('Maison');
    expect(selectProgramSession(programId, 'session-2').ok).toBe(true);
    await render(
      <ThemeProvider>
        <SeancesScreen />
      </ThemeProvider>
    );

    const banner = screen.getByTestId('custom-selection-banner');
    expect(within(banner).getByText('Maison')).toBeOnTheScreen();
    expect(within(banner).getByText(/Séance B · 0 exercice/)).toBeOnTheScreen();
    expect(within(banner).queryByText(/lot P2\.4/)).toBeNull();
    expect(screen.getByTestId('hero-title')).toHaveTextContent('Séance B');

    await fireEvent.press(screen.getByTestId('clear-program-selection'));
    expect(stateStore.getState().selectedProgramId).toBe(PRESET_PROGRAM_ID);
    expect(stateStore.getState().selectedProgramSessionId).toBeNull();
    expect(screen.queryByTestId('custom-selection-banner')).toBeNull();
    expect(screen.getByTestId('hero-title')).toHaveTextContent('Push A');
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);
  });

  it('affiche les exercices d’une séance personnalisée avec le catalogue', async () => {
    const programId = seedCustomProgram('Maison', false);
    // Ajoute manuellement un exercice via l'état persisté pour vérifier le rendu en lecture.
    stateStore.setState((current) => ({
      ...current,
      programs: current.programs.map((program) =>
        program.id === programId
          ? {
              ...program,
              sessions: [
                {
                  ...program.sessions[0],
                  exercises: [
                    { id: 'ex-1', exerciseId: 'pompes', sets: 4, reps: '8-15', rest: 90 },
                    { id: 'ex-2', exerciseId: 'inconnu', sets: 3, reps: '10', rest: 60 },
                  ],
                },
              ],
            }
          : program
      ),
    }));
    await renderDetail(programId);

    expect(screen.getByTestId('program-summary')).toHaveTextContent(
      '1 séance · 2 exercices · 7 séries'
    );
    expect(screen.getByText('Pompes')).toBeOnTheScreen();
    expect(screen.getByText('4 × 8-15 · repos 90 s')).toBeOnTheScreen();
    expect(screen.getByText('Exercice retiré du catalogue')).toBeOnTheScreen();
    expect(screen.queryByText('Lecture seule pour l’instant')).toBeNull();
  });
});
