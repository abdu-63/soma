import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ScrollView } from 'react-native';

import { AuthService } from '@/auth';
import { CoachService, type CoachMessage, type CoachSessionProposal } from '@/coach';
import { defaultAppState, type AppState } from '@/domain';
import { saveLocalConsentRecord } from '@/legal';
import { CoachScreen } from '@/screens';
import { stateStore } from '@/storage';
import { ThemeProvider } from '@/theme';

import { createFakeAuthClient, makeSession } from '../../test-utils/auth';
import { createMemoryStorage } from '../../test-utils/cloud';
import {
  createFakeCoachCloud,
  makeCoachMessage,
  makeCoachSendResponse,
} from '../../test-utils/coach';
import { makeConsentRecord } from '../../test-utils/legal';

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

const PROPOSAL: CoachSessionProposal = {
  type: 'program_session_proposal',
  name: 'Jambes maison',
  exercises: [
    { exerciseId: 'squat', sets: 4, reps: '8-12', rest: 90 },
    { exerciseId: 'fentes', sets: 3, reps: '10-12 par jambe', rest: 60 },
  ],
};

function stateWithPrograms(
  programs: AppState['programs'] = [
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
  ]
): AppState {
  return { ...defaultAppState(), programs };
}

async function renderCoach(
  options: {
    signedIn?: boolean;
    consent?: boolean;
    used?: number;
    cloud?: ReturnType<typeof createFakeCoachCloud>;
    state?: AppState;
    onOpenAccount?: jest.Mock;
    onOpenManualCreate?: jest.Mock;
    onOpenCreator?: jest.Mock;
    onBack?: jest.Mock;
    now?: () => number;
  } = {}
) {
  const authFake = createFakeAuthClient(
    options.signedIn === false ? null : makeSession('alice@example.fr')
  );
  const auth = new AuthService(authFake.client);
  await auth.init();
  const cloud = options.cloud ?? createFakeCoachCloud({ used: options.used ?? 5 });
  const storage = createMemoryStorage();
  if (options.consent !== false) {
    await saveLocalConsentRecord(makeConsentRecord(), storage);
  }
  const service = new CoachService(cloud.client, {
    storage,
    now: options.now ?? (() => Date.UTC(2026, 11, 26, 12)),
  });
  const onOpenAccount = options.onOpenAccount ?? jest.fn();
  const onOpenManualCreate = options.onOpenManualCreate ?? jest.fn();
  const onOpenCreator = options.onOpenCreator ?? jest.fn();
  const onBack = options.onBack ?? jest.fn();
  const view = await render(
    <ThemeProvider initialPreference="light">
      <CoachScreen
        service={service}
        auth={auth}
        onBack={onBack}
        onOpenAccount={onOpenAccount}
        onOpenManualCreate={onOpenManualCreate}
        onOpenCreator={onOpenCreator}
      />
    </ThemeProvider>
  );
  return {
    ...view,
    cloud,
    auth,
    authFake,
    onOpenAccount,
    onOpenManualCreate,
    onOpenCreator,
    onBack,
  };
}

describe('CoachScreen — porte compte/consentement et avertissements (P5.2a/P5.4)', () => {
  beforeEach(async () => {
    stateStore.setState(stateWithPrograms());
    await stateStore.flush();
  });

  it('sans compte : invitation à se connecter, avertissement santé visible, app utilisable', async () => {
    const { onOpenAccount, onOpenManualCreate } = await renderCoach({ signedIn: false });
    expect(await screen.findByTestId('coach-signed-out-gate')).toBeOnTheScreen();
    expect(screen.getByTestId('coach-health-warning')).toHaveTextContent(
      /Tu discutes avec une IA.*pas un avis médical.*pas un dispositif médical/
    );
    expect(screen.queryByTestId('coach-input')).toBeNull();
    await fireEvent.press(screen.getByTestId('coach-open-account-button'));
    expect(onOpenAccount).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId('coach-manual-create-gate'));
    expect(onOpenManualCreate).toHaveBeenCalledTimes(1);
  });

  it('connecté sans consentement : renvoie vers Compte sans afficher le chat', async () => {
    const { onOpenAccount } = await renderCoach({ signedIn: true, consent: false });
    expect(await screen.findByTestId('coach-consent-required')).toBeOnTheScreen();
    expect(
      screen.getByText(/Accepte la politique de confidentialité dans Compte/)
    ).toBeOnTheScreen();
    expect(screen.queryByTestId('coach-input')).toBeNull();
    await fireEvent.press(screen.getByTestId('coach-open-account-button'));
    expect(onOpenAccount).toHaveBeenCalledTimes(1);
  });

  it('affiche le quota restant et l’état vide quand l’accès est prêt', async () => {
    await renderCoach({ used: 5 });
    expect(await screen.findByTestId('coach-chat')).toBeOnTheScreen();
    expect(screen.getByTestId('coach-quota-label')).toHaveTextContent(
      '15 messages restants aujourd’hui'
    );
    expect(screen.getByTestId('coach-empty-state')).toBeOnTheScreen();
    expect(screen.getByTestId('coach-health-warning')).toHaveTextContent(/Pas un avis médical/i);
  });
});

describe('CoachScreen — chat, quota, erreurs et repli manuel', () => {
  beforeEach(async () => {
    stateStore.setState(stateWithPrograms());
    await stateStore.flush();
  });

  it('envoie un message, affiche la réponse, met à jour le quota et transmet un contexte borné', async () => {
    const cloud = createFakeCoachCloud({ used: 5 });
    cloud.respondWith(
      makeCoachSendResponse({
        userMessage: { content: 'Propose une séance jambes' },
        assistantMessage: {
          id: 'msg-assistant-1',
          content: 'Voici une proposition de séance pour les jambes.',
          metadata: { proposal: PROPOSAL },
        },
        quota: { limit: 20, used: 6, remaining: 14, date: '2026-12-26' },
      })
    );
    const { onOpenCreator } = await renderCoach({ cloud });
    await screen.findByTestId('coach-chat');

    await fireEvent.changeText(screen.getByTestId('coach-input'), 'Propose une séance jambes');
    await fireEvent.press(screen.getByTestId('coach-send-button'));

    expect(
      await screen.findByText('Voici une proposition de séance pour les jambes.')
    ).toBeOnTheScreen();
    expect(screen.getByTestId('coach-quota-label')).toHaveTextContent(
      '14 messages restants aujourd’hui'
    );
    expect(cloud.invokeCoach).toHaveBeenCalledTimes(1);
    const sent = cloud.invokeCoach.mock.calls[0]?.[0];
    expect(sent?.message).toBe('Propose une séance jambes');
    expect(sent?.conversationId).toBeNull();
    expect(sent?.context.activeProgramName).toBe('Push / Pull maison');
    expect(sent?.context.programsSummary).toContain('Maison');
    expect(sent?.context.historySummary).toContain('Aucune séance terminée');
    expect(JSON.stringify(sent?.context)).not.toContain('alice@example.fr');

    expect(screen.getByTestId('coach-proposal-msg-assistant-1')).toBeOnTheScreen();
    expect(screen.getByTestId('coach-proposal-exercise-squat')).toHaveTextContent(/Squat/);
    expect(screen.getByTestId('coach-proposal-exercise-fentes')).toHaveTextContent(/Fentes/);
    expect(screen.getByText(/Rien n’est enregistré automatiquement/)).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('coach-open-creator-msg-assistant-1'));
    expect(onOpenCreator).toHaveBeenCalledTimes(1);
    expect(onOpenCreator).toHaveBeenCalledWith({
      programId: 'prog-1',
      draft: {
        name: 'Jambes maison',
        exercises: [
          { id: 'ex-1', exerciseId: 'squat', sets: 4, reps: '8-12', rest: 90 },
          { id: 'ex-2', exerciseId: 'fentes', sets: 3, reps: '10-12 par jambe', rest: 60 },
        ],
      },
    });
    // Aucune sauvegarde automatique dans l'état local.
    expect(stateStore.getState().programs[0]?.sessions).toHaveLength(1);
  });

  it('permet de choisir le programme cible quand plusieurs programmes existent', async () => {
    const programs: AppState['programs'] = [
      {
        id: 'prog-1',
        name: 'Maison',
        sessions: [{ id: 'session-1', name: 'Séance A', exercises: [] }],
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 'prog-2',
        name: 'Salle',
        sessions: [{ id: 'session-1', name: 'Séance A', exercises: [] }],
        createdAt: 2,
        updatedAt: 2,
      },
    ];
    stateStore.setState(stateWithPrograms(programs));
    await stateStore.flush();
    const cloud = createFakeCoachCloud({ used: 0 });
    cloud.respondWith(
      makeCoachSendResponse({
        assistantMessage: { id: 'msg-p', content: 'Essaie ça.', metadata: { proposal: PROPOSAL } },
      })
    );
    const { onOpenCreator } = await renderCoach({ cloud });
    await screen.findByTestId('coach-chat');
    await fireEvent.changeText(screen.getByTestId('coach-input'), 'Une séance ?');
    await fireEvent.press(screen.getByTestId('coach-send-button'));
    await screen.findByTestId('coach-proposal-msg-p');
    await fireEvent.press(screen.getByTestId('coach-target-program-prog-2'));
    await fireEvent.press(screen.getByTestId('coach-open-creator-msg-p'));
    expect(onOpenCreator).toHaveBeenCalledWith(expect.objectContaining({ programId: 'prog-2' }));
  });

  it('ignore une proposition invalide avec un message clair et sans bouton créateur', async () => {
    const cloud = createFakeCoachCloud({ used: 0 });
    cloud.respondWith(
      makeCoachSendResponse({
        assistantMessage: {
          id: 'msg-bad',
          content: 'Voici une séance.',
          metadata: {
            proposal: {
              type: 'program_session_proposal',
              name: 'Inventée',
              exercises: [{ exerciseId: 'exercice-invente', sets: 3, reps: '10', rest: 60 }],
            },
          },
        },
      })
    );
    await renderCoach({ cloud });
    await screen.findByTestId('coach-chat');
    await fireEvent.changeText(screen.getByTestId('coach-input'), 'Une séance ?');
    await fireEvent.press(screen.getByTestId('coach-send-button'));
    expect(await screen.findByTestId('coach-proposal-invalid-msg-bad')).toHaveTextContent(
      /absent du catalogue/
    );
    expect(screen.queryByTestId('coach-proposal-msg-bad')).toBeNull();
    expect(screen.queryByTestId('coach-open-creator-msg-bad')).toBeNull();

    // Cas où le serveur a déjà rejeté la proposition (drapeau metadata).
    cloud.respondWith(
      makeCoachSendResponse({
        assistantMessage: {
          id: 'msg-bad-server',
          content: 'Message conservé.',
          metadata: { proposal: null, proposalInvalid: true },
        },
      })
    );
    await fireEvent.changeText(screen.getByTestId('coach-input'), 'Encore une séance ?');
    await fireEvent.press(screen.getByTestId('coach-send-button'));
    expect(await screen.findByTestId('coach-proposal-invalid-msg-bad-server')).toHaveTextContent(
      /Proposition de séance ignorée/
    );
    expect(screen.getByText('Message conservé.')).toBeOnTheScreen();
  });

  it('sans programme personnalisé : propose d’ouvrir les programmes au lieu du créateur', async () => {
    stateStore.setState(stateWithPrograms([]));
    await stateStore.flush();
    const cloud = createFakeCoachCloud({ used: 0 });
    cloud.respondWith(
      makeCoachSendResponse({
        assistantMessage: { id: 'msg-p', content: 'Essaie ça.', metadata: { proposal: PROPOSAL } },
      })
    );
    const { onOpenManualCreate, onOpenCreator } = await renderCoach({ cloud });
    await screen.findByTestId('coach-chat');
    await fireEvent.changeText(screen.getByTestId('coach-input'), 'Une séance ?');
    await fireEvent.press(screen.getByTestId('coach-send-button'));
    await screen.findByTestId('coach-proposal-msg-p');
    expect(screen.queryByTestId('coach-open-creator-msg-p')).toBeNull();
    await fireEvent.press(screen.getByTestId('coach-open-programs-msg-p'));
    expect(onOpenManualCreate).toHaveBeenCalledTimes(1);
    expect(onOpenCreator).not.toHaveBeenCalled();
  });

  it('quota dépassé : message clair, quota à zéro et repli vers la création manuelle', async () => {
    const cloud = createFakeCoachCloud({ used: 19 });
    cloud.failWith({
      status: 429,
      code: 'quota_exceeded',
      message: 'quota',
      quota: { limit: 20, used: 20, remaining: 0, date: '2026-12-26' },
    });
    const { onOpenManualCreate } = await renderCoach({ cloud });
    await screen.findByTestId('coach-chat');
    const input = screen.getByTestId('coach-input');
    await fireEvent.changeText(input, 'Encore une question');
    await fireEvent.press(screen.getByTestId('coach-send-button'));
    expect(await screen.findByTestId('coach-error')).toHaveTextContent(/Quota quotidien atteint/);
    expect(screen.getByTestId('coach-quota-label')).toHaveTextContent(
      '0 message restant aujourd’hui'
    );
    expect(screen.getByTestId('coach-quota-reached')).toBeOnTheScreen();
    // Le message non envoyé est restauré dans le champ et l'optimiste retiré.
    expect(screen.getByTestId('coach-input').props.value).toBe('Encore une question');
    expect(screen.queryByTestId('coach-message-user')).toBeNull();
    expect(screen.getByTestId('coach-send-button').props.accessibilityState).toEqual({
      disabled: true,
    });
    await fireEvent.press(screen.getByTestId('coach-manual-create'));
    expect(onOpenManualCreate).toHaveBeenCalledTimes(1);
  });

  it('fournisseurs indisponibles : erreur + repli manuel', async () => {
    const cloud = createFakeCoachCloud();
    cloud.failWith({
      status: 503,
      code: 'provider_unavailable',
      message: 'indisponible',
    });
    const { onOpenManualCreate } = await renderCoach({ cloud });
    await screen.findByTestId('coach-chat');
    await fireEvent.changeText(screen.getByTestId('coach-input'), 'Bonjour');
    await fireEvent.press(screen.getByTestId('coach-send-button'));
    expect(await screen.findByTestId('coach-error')).toHaveTextContent(
      /momentanément indisponible/
    );
    await fireEvent.press(screen.getByTestId('coach-manual-create'));
    expect(onOpenManualCreate).toHaveBeenCalledTimes(1);
  });

  it('session expirée, erreur réseau et consentement serveur affichent des messages dédiés', async () => {
    const cloud = createFakeCoachCloud();
    await renderCoach({ cloud });
    await screen.findByTestId('coach-chat');
    await fireEvent.changeText(screen.getByTestId('coach-input'), 'Bonjour');

    cloud.failWith({ status: 401, code: 'unauthorized', message: 'jwt' });
    await fireEvent.press(screen.getByTestId('coach-send-button'));
    expect(await screen.findByTestId('coach-error')).toHaveTextContent(/session a expiré/i);
    expect(screen.queryByTestId('coach-manual-create')).toBeNull();

    cloud.failWith({ status: 0, message: 'Failed to fetch' });
    await fireEvent.press(screen.getByTestId('coach-send-button'));
    await waitFor(() => {
      expect(screen.getByTestId('coach-error')).toHaveTextContent(/Impossible de joindre le coach/);
    });

    const onOpenAccount = jest.fn();
    cloud.failWith({ status: 403, code: 'consent_required', message: 'consent' });
    await fireEvent.press(screen.getByTestId('coach-send-button'));
    expect(await screen.findByTestId('coach-error')).toHaveTextContent(
      /politique de confidentialité/
    );
    expect(screen.queryByTestId('coach-manual-create')).toBeNull();
    expect(onOpenAccount).not.toHaveBeenCalled();
  });

  it('quota déjà épuisé au chargement : envoi désactivé et repli manuel visible', async () => {
    const cloud = createFakeCoachCloud({ used: 20 });
    const { onOpenManualCreate } = await renderCoach({ cloud });
    await screen.findByTestId('coach-chat');
    expect(screen.getByTestId('coach-quota-label')).toHaveTextContent(
      '0 message restant aujourd’hui'
    );
    expect(screen.getByTestId('coach-send-button').props.accessibilityState).toEqual({
      disabled: true,
    });
    await fireEvent.press(screen.getByTestId('coach-manual-create-quota'));
    expect(onOpenManualCreate).toHaveBeenCalledTimes(1);
  });

  it('conversation supprimée ailleurs : repart en nouvelle conversation en conservant le texte', async () => {
    const cloud = createFakeCoachCloud({
      conversations: [
        {
          id: 'conv-1',
          title: 'Ancienne',
          createdAt: '2026-12-26T10:00:00Z',
          updatedAt: '2026-12-26T10:00:00Z',
        },
      ],
      messages: {
        'conv-1': [makeCoachMessage({ id: 'm-old', content: 'Ancien message' })],
      },
    });
    await renderCoach({ cloud });
    await screen.findByTestId('coach-chat');
    await fireEvent.press(screen.getByTestId('coach-history-toggle'));
    await fireEvent.press(screen.getByTestId('coach-conversation-conv-1'));
    await screen.findByText('Ancien message');

    cloud.failWith({
      status: 404,
      code: 'conversation_not_found',
      message: 'Conversation supprimée',
    });
    await fireEvent.changeText(screen.getByTestId('coach-input'), 'Nouvelle question');
    await fireEvent.press(screen.getByTestId('coach-send-button'));
    expect(await screen.findByTestId('coach-error')).toHaveTextContent(
      /supprimée ou n’est plus disponible/
    );
    expect(screen.getByTestId('coach-input').props.value).toBe('Nouvelle question');
    expect(cloud.invokeCoach.mock.calls[0]?.[0]?.conversationId).toBe('conv-1');

    cloud.respondWith(
      makeCoachSendResponse({
        conversation: { id: 'conv-new', title: 'Nouvelle question' },
        userMessage: { content: 'Nouvelle question' },
        assistantMessage: { id: 'msg-new', content: 'Nouvelle réponse' },
      })
    );
    await fireEvent.press(screen.getByTestId('coach-send-button'));
    expect(await screen.findByText('Nouvelle réponse')).toBeOnTheScreen();
    expect(cloud.invokeCoach.mock.calls[1]?.[0]?.conversationId).toBeNull();
  });

  it('rafraîchit le quota au changement de jour UTC avant d’envoyer', async () => {
    let nowMs = Date.UTC(2026, 11, 26, 23, 50, 0);
    const cloud = createFakeCoachCloud({ used: 20 });
    cloud.respondWith(
      makeCoachSendResponse({
        userMessage: { content: 'Nouveau jour' },
        assistantMessage: { id: 'msg-day', content: 'Reprise du jour' },
        quota: { limit: 20, used: 1, remaining: 19, date: '2026-12-27' },
      })
    );
    await renderCoach({ cloud, now: () => nowMs });
    await screen.findByTestId('coach-chat');
    expect(screen.getByTestId('coach-quota-label')).toHaveTextContent(
      '0 message restant aujourd’hui'
    );
    expect(screen.getByTestId('coach-send-button').props.accessibilityState).toEqual({
      disabled: true,
    });

    nowMs = Date.UTC(2026, 11, 27, 0, 5, 0);
    cloud.state.used = 0;
    await fireEvent.changeText(screen.getByTestId('coach-input'), 'Nouveau jour');
    expect(screen.getByTestId('coach-send-button').props.accessibilityState).toEqual({
      disabled: false,
    });
    await fireEvent.press(screen.getByTestId('coach-send-button'));
    expect(await screen.findByText('Reprise du jour')).toBeOnTheScreen();
    expect(cloud.getTodayUsage).toHaveBeenCalledTimes(2);
    expect(cloud.getTodayUsage).toHaveBeenLastCalledWith('user-1', '2026-12-27');
    expect(screen.getByTestId('coach-quota-label')).toHaveTextContent(
      '19 messages restants aujourd’hui'
    );
  });

  it('fait défiler vers le dernier message après envoi', async () => {
    const scrollSpy = jest
      .spyOn(ScrollView.prototype as unknown as { scrollToEnd: () => void }, 'scrollToEnd')
      .mockImplementation(() => undefined);
    const cloud = createFakeCoachCloud({ used: 0 });
    cloud.respondWith(
      makeCoachSendResponse({
        userMessage: { content: 'Bonjour' },
        assistantMessage: { id: 'msg-scroll', content: 'Réponse scroll' },
      })
    );
    await renderCoach({ cloud });
    await screen.findByTestId('coach-chat');
    await fireEvent.changeText(screen.getByTestId('coach-input'), 'Bonjour');
    await fireEvent.press(screen.getByTestId('coach-send-button'));
    await screen.findByText('Réponse scroll');
    await waitFor(() => {
      expect(scrollSpy).toHaveBeenCalledWith({ animated: true });
    });
    scrollSpy.mockRestore();
  });

  it('affiche l’état d’attente pendant la réponse puis le remplace', async () => {
    let resolveInvoke: (value: { data: unknown; error: null }) => void = () => undefined;
    const cloud = createFakeCoachCloud({ used: 0 });
    cloud.invokeCoach.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveInvoke = resolve;
        })
    );
    await renderCoach({ cloud });
    await screen.findByTestId('coach-chat');
    await fireEvent.changeText(screen.getByTestId('coach-input'), 'Bonjour');
    await fireEvent.press(screen.getByTestId('coach-send-button'));
    expect(screen.getByTestId('coach-pending')).toBeOnTheScreen();
    expect(screen.getByTestId('coach-send-button').props.accessibilityState).toEqual({
      disabled: true,
    });

    const response = makeCoachSendResponse({
      userMessage: { content: 'Bonjour' },
      assistantMessage: { id: 'msg-final', content: 'Réponse finale' },
    });
    resolveInvoke({ data: response, error: null });
    expect(await screen.findByText('Réponse finale')).toBeOnTheScreen();
    expect(screen.queryByTestId('coach-pending')).toBeNull();
  });
});

describe('CoachScreen — historique des conversations et suppression (P5.2b)', () => {
  beforeEach(async () => {
    stateStore.setState(stateWithPrograms());
    await stateStore.flush();
  });

  it('ignore une ouverture de conversation qui se termine après un changement de compte', async () => {
    let resolveMessages: (value: { data: CoachMessage[]; error: null }) => void = () => undefined;
    const cloud = createFakeCoachCloud({
      conversations: [
        {
          id: 'conv-1',
          title: 'Conv',
          createdAt: '2026-12-26T10:00:00Z',
          updatedAt: '2026-12-26T10:00:00Z',
        },
      ],
    });
    cloud.listMessages.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveMessages = resolve;
        })
    );
    const { authFake, auth } = await renderCoach({ cloud });
    await screen.findByTestId('coach-chat');
    await fireEvent.press(screen.getByTestId('coach-history-toggle'));
    await fireEvent.press(screen.getByTestId('coach-conversation-conv-1'));

    await act(async () => {
      authFake.emit('SIGNED_OUT', null);
      await Promise.resolve();
    });
    expect(await screen.findByTestId('coach-signed-out-gate')).toBeOnTheScreen();
    expect(auth.getState().status).toBe('signedOut');

    await act(async () => {
      resolveMessages({
        data: [makeCoachMessage({ id: 'm-late', content: 'Message tardif' })],
        error: null,
      });
      await Promise.resolve();
    });
    expect(screen.queryByText('Message tardif')).toBeNull();
    expect(screen.getByTestId('coach-signed-out-gate')).toBeOnTheScreen();
  });

  it('affiche, ouvre, supprime une conversation et efface tout l’historique avec confirmation', async () => {
    const cloud = createFakeCoachCloud({
      used: 3,
      conversations: [
        {
          id: 'conv-1',
          title: 'Conseil squat',
          createdAt: '2026-12-26T10:00:00.000Z',
          updatedAt: '2026-12-26T10:05:00.000Z',
        },
        {
          id: 'conv-2',
          title: 'Programme dos',
          createdAt: '2026-12-26T11:00:00.000Z',
          updatedAt: '2026-12-26T11:05:00.000Z',
        },
      ],
      messages: {
        'conv-1': [
          makeCoachMessage({ id: 'm-user', role: 'user', content: 'Question squat' }),
          makeCoachMessage({ id: 'm-assist', content: 'Ancienne réponse squat' }),
        ],
        'conv-2': [makeCoachMessage({ id: 'm-dos', content: 'Réponse dos' })],
      },
    });
    await renderCoach({ cloud });
    await screen.findByTestId('coach-chat');
    expect(screen.getByTestId('coach-history-toggle')).toHaveTextContent(/Historique \(2\)/);

    await fireEvent.press(screen.getByTestId('coach-history-toggle'));
    expect(screen.getByTestId('coach-history-panel')).toBeOnTheScreen();
    expect(screen.getByText('Conseil squat')).toBeOnTheScreen();
    expect(screen.getByText('Programme dos')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('coach-conversation-conv-1'));
    expect(await screen.findByText('Ancienne réponse squat')).toBeOnTheScreen();
    expect(screen.queryByTestId('coach-history-panel')).toBeNull();

    // Nouvelle conversation : vide les messages et repart sans conversationId.
    await fireEvent.press(screen.getByTestId('coach-new-conversation'));
    expect(screen.queryByText('Ancienne réponse squat')).toBeNull();
    expect(screen.getByTestId('coach-empty-state')).toBeOnTheScreen();
    cloud.respondWith(
      makeCoachSendResponse({
        conversation: { id: 'conv-3', title: 'Nouvelle' },
        userMessage: { content: 'Nouveau sujet' },
        assistantMessage: { id: 'msg-3', content: 'Réponse nouvelle' },
      })
    );
    await fireEvent.changeText(screen.getByTestId('coach-input'), 'Nouveau sujet');
    await fireEvent.press(screen.getByTestId('coach-send-button'));
    await screen.findByText('Réponse nouvelle');
    expect(cloud.invokeCoach.mock.calls[0]?.[0]?.conversationId).toBeNull();
    expect(screen.getByTestId('coach-history-toggle')).toHaveTextContent(/Historique \(3\)/);

    await fireEvent.press(screen.getByTestId('coach-history-toggle'));
    await fireEvent.press(screen.getByTestId('coach-delete-conversation-conv-1'));
    // Annuler ne supprime rien.
    expect(screen.getByTestId('coach-delete-dialog')).toBeOnTheScreen();
    expect(cloud.deleteConversation).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('Annuler'));
    await waitFor(() => {
      expect(screen.queryByTestId('coach-delete-dialog')).toBeNull();
    });
    expect(cloud.deleteConversation).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('coach-delete-conversation-conv-1'));
    await fireEvent.press(screen.getByText('Supprimer la conversation'));
    await waitFor(() => {
      expect(cloud.deleteConversation).toHaveBeenCalledWith('conv-1');
    });
    expect(screen.queryByText('Conseil squat')).toBeNull();

    await fireEvent.press(screen.getByTestId('coach-clear-history'));
    expect(screen.getByTestId('coach-clear-history-dialog')).toBeOnTheScreen();
    await fireEvent.press(screen.getByText('Supprimer l’historique'));
    await waitFor(() => {
      expect(cloud.deleteAllConversations).toHaveBeenCalledTimes(1);
      expect(cloud.state.conversations).toEqual([]);
    });
    expect(await screen.findByText('Aucune conversation enregistrée.')).toBeOnTheScreen();
    expect(cloud.deleteConversation).toHaveBeenCalledTimes(1);
  });

  it('gère l’échec de suppression et de chargement d’historique sans écran blanc', async () => {
    const cloud = createFakeCoachCloud({
      conversations: [
        {
          id: 'conv-1',
          title: 'Conv',
          createdAt: '2026-12-26T10:00:00Z',
          updatedAt: '2026-12-26T10:00:00Z',
        },
      ],
      messages: { 'conv-1': [makeCoachMessage()] },
    });
    await renderCoach({ cloud });
    await screen.findByTestId('coach-chat');

    await fireEvent.press(screen.getByTestId('coach-history-toggle'));
    cloud.listMessages.mockResolvedValueOnce({
      data: null,
      error: { status: 500, message: 'boom' },
    });
    await fireEvent.press(screen.getByTestId('coach-conversation-conv-1'));
    expect(await screen.findByTestId('coach-error')).toHaveTextContent(/n’a pas pu être chargée/);

    cloud.deleteConversation.mockResolvedValueOnce({
      data: null,
      error: { status: 500, message: 'boom' },
    });
    await fireEvent.press(screen.getByTestId('coach-delete-conversation-conv-1'));
    await fireEvent.press(screen.getByText('Supprimer la conversation'));
    expect(await screen.findByTestId('coach-error')).toHaveTextContent(/suppression.*échoué/i);
  });

  it('désactive la ligne pendant la suppression d’une conversation', async () => {
    let resolveDelete: (value: { data: null; error: null }) => void = () => undefined;
    const cloud = createFakeCoachCloud({
      conversations: [
        {
          id: 'conv-1',
          title: 'Conv',
          createdAt: '2026-12-26T10:00:00Z',
          updatedAt: '2026-12-26T10:00:00Z',
        },
      ],
    });
    cloud.deleteConversation.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveDelete = resolve;
        })
    );
    await renderCoach({ cloud });
    await screen.findByTestId('coach-chat');
    await fireEvent.press(screen.getByTestId('coach-history-toggle'));
    await fireEvent.press(screen.getByTestId('coach-delete-conversation-conv-1'));
    await fireEvent.press(screen.getByText('Supprimer la conversation'));
    expect(screen.getByTestId('coach-delete-conversation-conv-1').props.accessibilityState).toEqual(
      expect.objectContaining({ disabled: true })
    );
    expect(screen.getByTestId('coach-clear-history').props.accessibilityState).toEqual({
      disabled: true,
    });
    resolveDelete({ data: null, error: null });
    await waitFor(() => {
      expect(screen.queryByText('Conv')).toBeNull();
    });
  });

  it('si l’historique ne se charge pas au démarrage, le chat reste utilisable', async () => {
    const cloud = createFakeCoachCloud();
    cloud.listConversations.mockResolvedValueOnce({
      data: null,
      error: { status: 0, message: 'offline' },
    });
    await renderCoach({ cloud });
    expect(await screen.findByTestId('coach-error')).toHaveTextContent(
      /Impossible de joindre le coach IA/
    );
    expect(screen.getByTestId('coach-input')).toBeOnTheScreen();
    expect(screen.getByTestId('coach-empty-state')).toBeOnTheScreen();
  });
});
