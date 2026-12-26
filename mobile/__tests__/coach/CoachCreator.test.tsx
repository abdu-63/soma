import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { defaultAppState, type SessionSaveInput } from '@/domain';
import { hideToast } from '@/player/notices';
import { SessionEditorScreen } from '@/screens';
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

const DRAFT: SessionSaveInput = {
  name: 'Jambes maison',
  exercises: [
    { id: 'ex-1', exerciseId: 'squat', sets: 4, reps: '8-12', rest: 90 },
    { id: 'ex-2', exerciseId: 'fentes', sets: 3, reps: '10-12 par jambe', rest: 60 },
  ],
};

function seedProgram() {
  stateStore.setState({
    ...defaultAppState(),
    programs: [
      {
        id: 'prog-1',
        name: 'Maison',
        sessions: [
          {
            id: 'session-1',
            name: 'Séance A',
            exercises: [{ id: 'ex-1', exerciseId: 'pompes', sets: 3, reps: '10', rest: 60 }],
          },
        ],
        createdAt: 1,
        updatedAt: 1,
      },
    ],
  });
}

async function renderNewSessionEditor(initialDraft: SessionSaveInput | null = DRAFT) {
  const onClose = jest.fn();
  const view = await render(
    <ThemeProvider initialPreference="light">
      <SessionEditorScreen
        programId="prog-1"
        sessionId=""
        initialDraft={initialDraft}
        onClose={onClose}
      />
    </ThemeProvider>
  );
  return { ...view, onClose };
}

describe('SessionEditorScreen — préremplissage depuis une proposition du coach (P5.3)', () => {
  beforeEach(async () => {
    hideToast();
    seedProgram();
    await stateStore.flush();
  });

  afterEach(() => {
    hideToast();
  });

  it('préremplit une nouvelle séance sans la sauvegarder avant validation', async () => {
    const { onClose } = await renderNewSessionEditor();

    expect(screen.getByRole('header', { name: 'Nouvelle séance' })).toBeOnTheScreen();
    expect(screen.getByTestId('session-name-input').props.value).toBe('Jambes maison');
    expect(screen.getByTestId('editor-exercise-ex-1')).toBeOnTheScreen();
    expect(screen.getByTestId('editor-exercise-ex-2')).toBeOnTheScreen();
    expect(screen.getByTestId('sets-input-ex-1').props.value).toBe('4');
    expect(screen.getByTestId('reps-input-ex-1').props.value).toBe('8-12');
    expect(screen.getByTestId('rest-input-ex-1').props.value).toBe('90');
    // Aucune sauvegarde automatique à l'ouverture.
    expect(stateStore.getState().programs[0]?.sessions).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('cancel-session-edit'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(stateStore.getState().programs[0]?.sessions).toHaveLength(1);
  });

  it('n’enregistre qu’au clic « Enregistrer » et crée la séance dans le programme choisi', async () => {
    const { onClose } = await renderNewSessionEditor();
    await fireEvent.press(screen.getByTestId('save-session-button'));
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    const sessions = stateStore.getState().programs[0]?.sessions ?? [];
    expect(sessions).toHaveLength(2);
    expect(sessions[1]).toEqual({
      id: 'session-2',
      name: 'Jambes maison',
      exercises: [
        { id: 'ex-1', exerciseId: 'squat', sets: 4, reps: '8-12', rest: 90 },
        { id: 'ex-2', exerciseId: 'fentes', sets: 3, reps: '10-12 par jambe', rest: 60 },
      ],
    });
  });

  it('permet de modifier le brouillon et refuse un nom de séance dupliqué', async () => {
    await renderNewSessionEditor();
    await fireEvent.changeText(screen.getByTestId('session-name-input'), 'Séance A');
    expect(screen.getByTestId('session-name-error')).toHaveTextContent(
      'Une autre séance de ce programme porte déjà ce nom.'
    );
    await fireEvent.press(screen.getByTestId('save-session-button'));
    expect(stateStore.getState().programs[0]?.sessions).toHaveLength(1);

    await fireEvent.changeText(screen.getByTestId('session-name-input'), 'Haut du corps');
    await fireEvent.changeText(screen.getByTestId('sets-input-ex-1'), '5');
    await fireEvent.press(screen.getByTestId('save-session-button'));
    await waitFor(() => {
      expect(stateStore.getState().programs[0]?.sessions).toHaveLength(2);
    });
    expect(stateStore.getState().programs[0]?.sessions[1]?.name).toBe('Haut du corps');
    expect(stateStore.getState().programs[0]?.sessions[1]?.exercises[0]?.sets).toBe(5);
  });

  it('gère un brouillon absent sans planter', async () => {
    await renderNewSessionEditor(null);
    expect(screen.getByTestId('session-editor-not-found')).toBeOnTheScreen();
  });
});
