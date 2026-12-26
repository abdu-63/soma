import { fireEvent, render, screen } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { clearCoachCreatorDraft, readCoachCreatorDraft, storeCoachCreatorDraft } from '@/coach';

import CoachRoute from '../../app/coach';
import NewSessionRoute from '../../app/session/new';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: jest.fn(() => true),
  },
  useLocalSearchParams: jest.fn(),
  Stack: { Screen: () => null },
}));

jest.mock('@/screens', () => {
  const React = jest.requireActual('react') as typeof import('react');
  const { Pressable, Text } = jest.requireActual('react-native') as typeof import('react-native');
  const draft = {
    name: 'Jambes maison',
    exercises: [{ id: 'ex-1', exerciseId: 'squat', sets: 4, reps: '8-12', rest: 90 }],
  };
  return {
    CoachScreen: ({
      onOpenCreator,
      onOpenManualCreate,
    }: {
      onOpenCreator?: (payload: { programId: string; draft: typeof draft }) => void;
      onOpenManualCreate?: () => void;
    }) =>
      React.createElement(
        React.Fragment,
        null,
        React.createElement(
          Pressable,
          {
            testID: 'trigger-open-creator',
            onPress: () => onOpenCreator?.({ programId: 'prog-1', draft }),
          },
          React.createElement(Text, null, 'coach')
        ),
        React.createElement(
          Pressable,
          { testID: 'trigger-manual', onPress: () => onOpenManualCreate?.() },
          React.createElement(Text, null, 'manuel')
        )
      ),
    SessionEditorScreen: ({
      programId,
      sessionId,
      initialDraft,
    }: {
      programId: string;
      sessionId: string;
      initialDraft?: { name: string } | null;
    }) =>
      React.createElement(
        Text,
        { testID: 'new-session-probe' },
        `${programId}|${sessionId}|${initialDraft?.name ?? 'aucun'}`
      ),
  };
});

describe('routes /coach et /session/new (P5.3)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useLocalSearchParams as jest.Mock).mockReturnValue({});
  });

  it('/coach transmet la proposition au créateur via un brouillon transitoire', async () => {
    await render(<CoachRoute />);
    await fireEvent.press(screen.getByTestId('trigger-open-creator'));
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/session/new',
      params: { programId: 'prog-1', draftId: expect.any(String) },
    });
    const call = (router.push as jest.Mock).mock.calls[0]?.[0] as {
      params: { draftId: string };
    };
    const draft = readCoachCreatorDraft(call.params.draftId);
    expect(draft).toEqual({
      name: 'Jambes maison',
      exercises: [{ id: 'ex-1', exerciseId: 'squat', sets: 4, reps: '8-12', rest: 90 }],
    });
    clearCoachCreatorDraft(call.params.draftId);

    await fireEvent.press(screen.getByTestId('trigger-manual'));
    expect(router.push).toHaveBeenCalledWith('/programs');
  });

  it('/session/new préremplit l’éditeur et nettoie le brouillon au démontage', async () => {
    const draftId = storeCoachCreatorDraft({
      name: 'Jambes maison',
      exercises: [{ id: 'ex-1', exerciseId: 'squat', sets: 4, reps: '8-12', rest: 90 }],
    });
    (useLocalSearchParams as jest.Mock).mockReturnValue({ programId: 'prog-1', draftId });
    const view = await render(<NewSessionRoute />);
    expect(screen.getByTestId('new-session-probe')).toHaveTextContent('prog-1||Jambes maison');
    await view.unmount();
    expect(readCoachCreatorDraft(draftId)).toBeNull();
  });

  it('/session/new sans brouillon valide affiche l’éditeur sans préremplissage', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({
      programId: 'prog-1',
      draftId: 'inconnu',
    });
    await render(<NewSessionRoute />);
    expect(screen.getByTestId('new-session-probe')).toHaveTextContent('prog-1||aucun');
  });
});
