import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';

import {
  PRESET_PROGRAM_ID,
  PRESET_PROGRAM_NAME,
  PROGRAM,
  SCHEMA_VERSION,
  defaultAppState,
} from '@/domain';
import type { AppState, WorkoutLog } from '@/domain';
import { ProgresScreen } from '@/screens';
import { createCustomProgram } from '@/screens/appState';
import { stateStore } from '@/storage';
import { ThemeProvider, useTheme } from '@/theme';
import { AppText } from '@/ui';
import { MAX_EXPORT_LENGTH } from '@/transfer';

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

let mockFileText = '';
let mockFileSize = 100;
let mockFileReadError = false;
let mockFileReadCount = 0;

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(),
}));

jest.mock('expo-file-system', () => ({
  File: class MockFile {
    size: number;
    constructor() {
      this.size = mockFileSize;
    }
    async text() {
      mockFileReadCount += 1;
      if (mockFileReadError) throw new Error('lecture impossible');
      return mockFileText;
    }
  },
}));

const mockedGetDocumentAsync = DocumentPicker.getDocumentAsync as jest.Mock;

const NOW = Date.UTC(2026, 11, 25, 18, 0, 0);

function makeLog(id: string): WorkoutLog {
  return {
    id,
    programId: PRESET_PROGRAM_ID,
    programName: PRESET_PROGRAM_NAME,
    session: 'A',
    sessionName: 'Séance A',
    startedAt: NOW - 3_600_000,
    finishedAt: NOW - 600_000,
    durationSec: 2760,
    setsDone: 28,
    setsTotal: 32,
    exercisesDone: 9,
    exercisesTotal: 10,
    skipped: 1,
  };
}

function makeExportPayload(): { text: string; state: AppState } {
  const done = PROGRAM.B.exercises.map((exercise) => Array<boolean>(exercise.sets).fill(false));
  done[0] = done[0].map(() => true);
  const active = {
    session: 'B' as const,
    startedAt: NOW - 900_000,
    currentIndex: 1,
    done,
    skipped: PROGRAM.B.exercises.map(() => false),
    rest: null,
    hold: null,
  };
  const text = JSON.stringify({
    v: 1,
    selectedSession: 'A',
    active,
    history: [makeLog('import-2'), makeLog('import-1')],
    theme: 'dark',
    soundOn: false,
  });
  const state: AppState = {
    schemaVersion: SCHEMA_VERSION,
    selectedSession: 'B',
    active: {
      ...active,
      programId: PRESET_PROGRAM_ID,
      programName: PRESET_PROGRAM_NAME,
      sessionName: 'Séance B',
      exercises: PROGRAM.B.exercises,
    },
    history: [makeLog('import-2'), makeLog('import-1')],
    settings: { theme: 'dark', sound: false },
    programs: [],
    selectedProgramId: PRESET_PROGRAM_ID,
    selectedProgramSessionId: null,
    reminders: {
      enabled: false,
      days: [],
      time: '18:00',
      timezone: null,
      programId: null,
      sessionId: null,
    },
  };
  return { text, state };
}

function ThemeProbe() {
  const { preference, scheme } = useTheme();
  return (
    <>
      <AppText testID="probe-preference">{preference}</AppText>
      <AppText testID="probe-scheme">{scheme}</AppText>
    </>
  );
}

async function renderProgress() {
  return render(
    <ThemeProvider>
      <ThemeProbe />
      <ProgresScreen />
    </ThemeProvider>
  );
}

function makePickedAsset(overrides: Record<string, unknown> = {}) {
  return {
    name: 'soma-export-2026-12-25.json',
    size: 100,
    uri: 'file:///tmp/soma-export-2026-12-25.json',
    mimeType: 'application/json',
    lastModified: 0,
    ...overrides,
  };
}

describe('ImportDataSheet via ProgresScreen', () => {
  beforeEach(async () => {
    stateStore.setState(defaultAppState());
    await stateStore.flush();
    mockFileText = '';
    mockFileSize = 100;
    mockFileReadError = false;
    mockFileReadCount = 0;
    mockedGetDocumentAsync.mockReset();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('colle un export valide, affiche l’aperçu puis remplace les données après confirmation', async () => {
    stateStore.setState({ ...defaultAppState(), history: [makeLog('existing')] });
    await stateStore.flush();
    const announceSpy = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => {});
    const { text, state } = makeExportPayload();

    await renderProgress();
    expect(stateStore.getState().history.map((log) => log.id)).toEqual(['existing']);
    expect(screen.getByTestId('probe-preference')).toHaveTextContent('dark');

    await fireEvent.press(screen.getByTestId('import-data-button'));
    expect(screen.getByTestId('import-data-sheet')).toBeOnTheScreen();

    await fireEvent.changeText(screen.getByTestId('import-text-input'), text);
    await fireEvent.press(screen.getByTestId('import-analyse-button'));

    expect(screen.getByTestId('import-preview')).toBeOnTheScreen();
    expect(screen.getByLabelText('Séances : 2')).toBeOnTheScreen();
    expect(screen.getByLabelText('Séance en cours : Oui')).toBeOnTheScreen();
    expect(screen.getByLabelText('Thème : Sombre')).toBeOnTheScreen();
    expect(screen.getByLabelText('Son : Désactivé')).toBeOnTheScreen();
    expect(
      screen.getByLabelText(
        'Programmes personnalisés : 0 importé · programmes personnalisés actuels conservés'
      )
    ).toBeOnTheScreen();
    expect(screen.queryByTestId('import-error')).toBeNull();
    expect(screen.queryByTestId('import-warnings')).toBeNull();
    expect(announceSpy).toHaveBeenCalledWith(
      expect.stringContaining('Export analysé : 2 séances, séance en cours incluse')
    );

    await fireEvent.press(screen.getByTestId('import-replace-button'));

    expect(screen.getByTestId('import-confirm-panel')).toBeOnTheScreen();
    expect(screen.getByText('Remplacer tes données ?')).toBeOnTheScreen();
    expect(
      screen.getByText(
        'Toutes tes séances, ta séance en cours et tes réglages actuels seront remplacés par l’export importé. Tes programmes personnalisés actuels seront conservés. Cette action est irréversible.'
      )
    ).toBeOnTheScreen();
    expect(stateStore.getState().history.map((log) => log.id)).toEqual(['existing']);

    await fireEvent.press(screen.getByTestId('import-confirm-cancel'));
    expect(screen.queryByTestId('import-confirm-panel')).toBeNull();
    expect(screen.getByTestId('import-preview')).toBeOnTheScreen();
    expect(stateStore.getState().history.map((log) => log.id)).toEqual(['existing']);

    await fireEvent.press(screen.getByTestId('import-replace-button'));
    await fireEvent.press(screen.getByTestId('import-confirm-confirm'));

    await waitFor(() => {
      expect(stateStore.getState().history.map((log) => log.id)).toEqual(['import-2', 'import-1']);
    });
    expect(stateStore.getState().active?.session).toBe('B');
    expect(stateStore.getState().selectedSession).toBe('B');
    expect(stateStore.getState().settings).toEqual({ theme: 'dark', sound: false });
    expect(stateStore.getState()).toEqual(state);
    await waitFor(() => {
      expect(screen.queryByTestId('import-data-sheet')).toBeNull();
    });
    expect(screen.getByText('2 séances importées')).toBeOnTheScreen();
    expect(screen.getByTestId('probe-preference')).toHaveTextContent('dark');
    expect(screen.getByTestId('probe-scheme')).toHaveTextContent('dark');
  });

  it('affiche une erreur accessible pour un export invalide et laisse l’état inchangé', async () => {
    stateStore.setState({ ...defaultAppState(), history: [makeLog('existing')] });
    await stateStore.flush();
    const announceSpy = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => {});

    await renderProgress();
    await fireEvent.press(screen.getByTestId('import-data-button'));
    await fireEvent.changeText(screen.getByTestId('import-text-input'), '{"foo":"bar"}');
    await fireEvent.press(screen.getByTestId('import-analyse-button'));

    expect(screen.getByTestId('import-error')).toBeOnTheScreen();
    expect(
      screen.getByText('Format non reconnu : ce fichier ne vient pas de Soma.')
    ).toBeOnTheScreen();
    expect(announceSpy).toHaveBeenCalledWith(
      'Format non reconnu : ce fichier ne vient pas de Soma.'
    );
    expect(screen.queryByTestId('import-preview')).toBeNull();
    expect(screen.queryByTestId('import-replace-button')).toBeNull();
    expect(stateStore.getState().history.map((log) => log.id)).toEqual(['existing']);
  });

  it('rejette un export corrompu reconnu sans écraser les données', async () => {
    stateStore.setState({ ...defaultAppState(), history: [makeLog('existing')] });
    await stateStore.flush();

    await renderProgress();
    await fireEvent.press(screen.getByTestId('import-data-button'));
    await fireEvent.changeText(
      screen.getByTestId('import-text-input'),
      '{"v":1,"history":["x"],"theme":"dark"}'
    );
    await fireEvent.press(screen.getByTestId('import-analyse-button'));

    expect(
      screen.getByText('Aucune donnée exploitable dans cet export : il est corrompu.')
    ).toBeOnTheScreen();
    expect(screen.queryByTestId('import-preview')).toBeNull();
    expect(screen.queryByTestId('import-replace-button')).toBeNull();
    expect(stateStore.getState().history.map((log) => log.id)).toEqual(['existing']);
  });

  it('affiche les avertissements d’un export partiellement illisible', async () => {
    const validLog = makeLog('ok');
    await renderProgress();
    await fireEvent.press(screen.getByTestId('import-data-button'));
    await fireEvent.changeText(
      screen.getByTestId('import-text-input'),
      JSON.stringify({ v: 1, history: ['x', validLog], theme: 'dark' })
    );
    await fireEvent.press(screen.getByTestId('import-analyse-button'));

    expect(screen.getByLabelText('Séances : 1')).toBeOnTheScreen();
    expect(screen.getByTestId('import-warnings')).toBeOnTheScreen();
    expect(screen.getByLabelText('1 séance illisible ignorée.')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('import-replace-button'));
    expect(screen.getByTestId('import-confirm-panel')).toBeOnTheScreen();
    expect(screen.getByLabelText('1 séance illisible ignorée.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('import-confirm-confirm'));

    await waitFor(() => {
      expect(stateStore.getState().history.map((log) => log.id)).toEqual(['ok']);
    });
  });

  it('refuse un export surdimensionné côté UI', async () => {
    await renderProgress();
    await fireEvent.press(screen.getByTestId('import-data-button'));
    await fireEvent.changeText(
      screen.getByTestId('import-text-input'),
      'x'.repeat(MAX_EXPORT_LENGTH + 1)
    );
    await fireEvent.press(screen.getByTestId('import-analyse-button'));

    expect(screen.getByText('Export trop volumineux (2 Mo maximum).')).toBeOnTheScreen();
    expect(screen.queryByTestId('import-preview')).toBeNull();
    expect(screen.queryByTestId('import-replace-button')).toBeNull();
    expect(stateStore.getState()).toEqual(defaultAppState());
  });

  it('charge un fichier .json valide dans le champ texte puis analyse', async () => {
    const { text } = makeExportPayload();
    mockFileText = text;
    mockFileSize = text.length;
    mockedGetDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [makePickedAsset()],
    });

    await renderProgress();
    await fireEvent.press(screen.getByTestId('import-data-button'));
    await fireEvent.press(screen.getByTestId('import-pick-file-button'));

    await waitFor(() => {
      expect(screen.getByTestId('import-text-input').props.value).toBe(text);
    });
    expect(mockFileReadCount).toBe(1);

    await fireEvent.press(screen.getByTestId('import-analyse-button'));
    expect(screen.getByLabelText('Séances : 2')).toBeOnTheScreen();
  });

  it('ignore l’annulation du sélecteur de fichier et laisse le champ intact', async () => {
    mockedGetDocumentAsync.mockResolvedValue({ canceled: true, assets: null });

    await renderProgress();
    await fireEvent.press(screen.getByTestId('import-data-button'));
    await fireEvent.changeText(screen.getByTestId('import-text-input'), '{"v":1}');
    await fireEvent.press(screen.getByTestId('import-pick-file-button'));

    await waitFor(() => {
      expect(mockedGetDocumentAsync).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByTestId('import-text-input').props.value).toBe('{"v":1}');
    expect(screen.queryByTestId('import-error')).toBeNull();
    expect(mockFileReadCount).toBe(0);
  });

  it('rejette un fichier trop lourd ou d’un format non pris en charge avant lecture', async () => {
    await renderProgress();
    await fireEvent.press(screen.getByTestId('import-data-button'));

    mockedGetDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [makePickedAsset({ size: MAX_EXPORT_LENGTH + 1 })],
    });
    await fireEvent.press(screen.getByTestId('import-pick-file-button'));
    await waitFor(() => {
      expect(screen.getByText('Export trop volumineux (2 Mo maximum).')).toBeOnTheScreen();
    });
    expect(mockFileReadCount).toBe(0);
    expect(screen.getByTestId('import-text-input').props.value).toBe('');

    mockedGetDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [makePickedAsset({ name: 'photo.png', mimeType: 'image/png', size: 100 })],
    });
    await fireEvent.press(screen.getByTestId('import-pick-file-button'));
    await waitFor(() => {
      expect(
        screen.getByText('Format de fichier non pris en charge : choisis un fichier .json.')
      ).toBeOnTheScreen();
    });
    expect(mockFileReadCount).toBe(0);
  });

  it('rejette un JSON corrompu, permet d’annuler et réinitialise à la réouverture', async () => {
    await renderProgress();
    await fireEvent.press(screen.getByTestId('import-data-button'));
    await fireEvent.changeText(screen.getByTestId('import-text-input'), '{oops');
    await fireEvent.press(screen.getByTestId('import-analyse-button'));

    expect(
      screen.getByText('JSON invalide : vérifie que tu as collé tout le fichier.')
    ).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('import-cancel-button'));
    await waitFor(() => {
      expect(screen.queryByTestId('import-data-sheet')).toBeNull();
    });
    expect(stateStore.getState()).toEqual(defaultAppState());

    await fireEvent.press(screen.getByTestId('import-data-button'));
    expect(screen.getByTestId('import-text-input').props.value).toBe('');
    expect(screen.queryByTestId('import-error')).toBeNull();
  });

  it('conserve les programmes personnalisés actuels lors de l’import d’un export sans programmes', async () => {
    const created = createCustomProgram('Maison', NOW);
    if (!created.ok || !created.program) throw new Error('Création de programme attendue');
    const programId = created.program.id;
    stateStore.setState({
      ...defaultAppState(),
      programs: created.programs,
      selectedProgramId: programId,
      selectedProgramSessionId: 'session-1',
    });
    await stateStore.flush();

    await renderProgress();
    await fireEvent.press(screen.getByTestId('import-data-button'));
    await fireEvent.changeText(
      screen.getByTestId('import-text-input'),
      JSON.stringify({ v: 1, history: [makeLog('legacy-1')], theme: 'dark', soundOn: true })
    );
    await fireEvent.press(screen.getByTestId('import-analyse-button'));

    expect(screen.getByTestId('import-preview-programs')).toHaveTextContent(
      /0 importé · programmes personnalisés actuels conservés/
    );
    await fireEvent.press(screen.getByTestId('import-replace-button'));
    expect(screen.getByTestId('import-confirm-programs')).toHaveTextContent(
      /0 importé · programmes personnalisés actuels conservés/
    );
    expect(
      screen.getByText(
        'Toutes tes séances, ta séance en cours et tes réglages actuels seront remplacés par l’export importé. Tes programmes personnalisés actuels seront conservés. Cette action est irréversible.'
      )
    ).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('import-confirm-confirm'));
    await waitFor(() => {
      expect(stateStore.getState().history.map((log) => log.id)).toEqual(['legacy-1']);
    });
    expect(stateStore.getState().programs).toEqual(created.programs);
    expect(stateStore.getState().selectedProgramId).toBe(programId);
    expect(stateStore.getState().selectedProgramSessionId).toBe('session-1');
  });

  it('remplace les programmes personnalisés actuels avec un export v3 qui en contient', async () => {
    const created = createCustomProgram('Ancien', NOW);
    if (!created.ok || !created.program) throw new Error('Création de programme attendue');
    await stateStore.flush();

    const exportedProgram = {
      id: 'prog-export',
      name: 'Nouveau',
      sessions: [{ id: 'session-1', name: 'Séance A', exercises: [] }],
      createdAt: NOW - 1000,
      updatedAt: NOW - 1000,
    };

    await renderProgress();
    await fireEvent.press(screen.getByTestId('import-data-button'));
    await fireEvent.changeText(
      screen.getByTestId('import-text-input'),
      JSON.stringify({
        schemaVersion: SCHEMA_VERSION,
        selectedSession: 'A',
        active: null,
        history: [],
        settings: { theme: 'light', sound: true },
        programs: [exportedProgram],
        selectedProgramId: 'prog-export',
        selectedProgramSessionId: 'session-1',
      })
    );
    await fireEvent.press(screen.getByTestId('import-analyse-button'));

    expect(screen.getByTestId('import-preview-programs')).toHaveTextContent(
      /1 importé · programmes personnalisés actuels remplacés/
    );
    await fireEvent.press(screen.getByTestId('import-replace-button'));
    expect(screen.getByTestId('import-confirm-programs')).toHaveTextContent(
      /1 importé · programmes personnalisés actuels remplacés/
    );
    expect(
      screen.getByText(
        'Toutes tes séances, ta séance en cours et tes réglages actuels seront remplacés par l’export importé. Tes programmes personnalisés actuels seront remplacés par ceux de l’export. Cette action est irréversible.'
      )
    ).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('import-confirm-confirm'));
    await waitFor(() => {
      expect(stateStore.getState().programs.map((program) => program.name)).toEqual(['Nouveau']);
    });
    expect(stateStore.getState().selectedProgramId).toBe('prog-export');
  });
});
