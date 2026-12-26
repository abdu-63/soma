import { act, render, screen, waitFor } from '@testing-library/react-native';
import * as Audio from 'expo-audio';
import * as Haptics from 'expo-haptics';
import * as KeepAwake from 'expo-keep-awake';
import { AppState, Text } from 'react-native';

import { primeChimeAudio, playChimeSound, resetChimeAudio } from '@/feedback/audio';
import { triggerHaptic } from '@/feedback/haptics';
import { useScreenAwake } from '@/feedback';
import {
  SCREEN_AWAKE_TAG,
  resetScreenAwake,
  retryScreenAwake,
  screenAwakeStatusLabel,
  subscribeScreenAwake,
  useScreenAwakeStatus,
} from '@/feedback/keepAwake';
import { playerFeedback } from '@/player/feedback';

type FakePlayer = {
  volume: number;
  currentTime: number;
  playing: boolean;
  play: jest.Mock;
  pause: jest.Mock;
  seekTo: jest.Mock;
  remove: jest.Mock;
};

function makeFakePlayer(): FakePlayer {
  return {
    volume: 1,
    currentTime: 0,
    playing: false,
    play: jest.fn(),
    pause: jest.fn(),
    seekTo: jest.fn(async () => {}),
    remove: jest.fn(),
  };
}

let appStateListener: ((next: string) => void) | null = null;

beforeEach(() => {
  resetChimeAudio();
  resetScreenAwake();
  jest.clearAllMocks();
  AppState.currentState = 'active';
  appStateListener = null;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    appStateListener = handler as unknown as (next: string) => void;
    return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
  jest.mocked(Audio.createAudioPlayer).mockImplementation(() => makeFakePlayer() as never);
  jest.mocked(Audio.setAudioModeAsync).mockResolvedValue(undefined);
  jest.mocked(Haptics.impactAsync).mockResolvedValue(undefined);
  jest.mocked(Haptics.notificationAsync).mockResolvedValue(undefined);
  jest.mocked(KeepAwake.isAvailableAsync).mockResolvedValue(true);
  jest.mocked(KeepAwake.activateKeepAwakeAsync).mockResolvedValue(undefined);
  jest.mocked(KeepAwake.deactivateKeepAwake).mockResolvedValue(undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

function ScreenAwakeProbe() {
  useScreenAwake();
  const status = useScreenAwakeStatus();
  return <Text testID="awake-status">{status}</Text>;
}

describe('service audio', () => {
  it('reste silencieux et ne charge rien quand le son est désactivé', () => {
    playerFeedback.primeAudio(false);
    playerFeedback.playChime(false, false);
    playerFeedback.playChime(true, false);

    expect(Audio.createAudioPlayer).not.toHaveBeenCalled();
    expect(Audio.setAudioModeAsync).not.toHaveBeenCalled();
  });

  it('prépare la session audio et joue le bon carillon quand le son est activé', async () => {
    playerFeedback.primeAudio(true);

    expect(Audio.setAudioModeAsync).toHaveBeenCalledWith({
      playsInSilentMode: true,
      interruptionMode: 'mixWithOthers',
    });
    const results = jest.mocked(Audio.createAudioPlayer).mock.results;
    expect(results).toHaveLength(2);
    const restPlayer = results[0].value as FakePlayer;
    const celebrationPlayer = results[1].value as FakePlayer;

    playerFeedback.playChime(false, true);
    await waitFor(() => expect(restPlayer.play).toHaveBeenCalledTimes(1));
    expect(celebrationPlayer.play).not.toHaveBeenCalled();

    playerFeedback.playChime(true, true);
    await waitFor(() => expect(celebrationPlayer.play).toHaveBeenCalledTimes(1));
  });

  it('attend que le mode audio soit appliqué avant de jouer le premier carillon', async () => {
    let resolveMode: () => void = () => {};
    jest.mocked(Audio.setAudioModeAsync).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveMode = resolve;
        })
    );

    playChimeSound(false, true);
    const restPlayer = jest.mocked(Audio.createAudioPlayer).mock.results[0].value as FakePlayer;
    expect(restPlayer.play).not.toHaveBeenCalled();

    resolveMode();
    await waitFor(() => expect(restPlayer.play).toHaveBeenCalledTimes(1));
  });

  it('redémarre le carillon depuis le début s’il a déjà été joué', async () => {
    primeChimeAudio(true);
    const restPlayer = jest.mocked(Audio.createAudioPlayer).mock.results[0].value as FakePlayer;
    restPlayer.currentTime = 0.71;
    restPlayer.playing = true;

    playChimeSound(false, true);

    await waitFor(() => expect(restPlayer.pause).toHaveBeenCalled());
    expect(restPlayer.seekTo).toHaveBeenCalledWith(0);
    await waitFor(() => expect(restPlayer.play).toHaveBeenCalledTimes(1));
  });

  it('ignore proprement une erreur audio', () => {
    jest.mocked(Audio.createAudioPlayer).mockImplementation(() => {
      throw new Error('audio indisponible');
    });
    jest.mocked(Audio.setAudioModeAsync).mockRejectedValueOnce(new Error('session refusée'));

    expect(() => playerFeedback.playChime(false, true)).not.toThrow();
  });
});

describe('service haptique', () => {
  it('déclenche un impact léger puis une notification de succès', () => {
    playerFeedback.haptic(12);
    expect(Haptics.impactAsync).toHaveBeenCalledWith('light');
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();

    playerFeedback.haptic([18, 40, 18]);
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('success');
  });

  it('ignore une erreur haptique sans planter', () => {
    jest.mocked(Haptics.impactAsync).mockRejectedValueOnce(new Error('pas de moteur'));
    jest.mocked(Haptics.notificationAsync).mockRejectedValueOnce(new Error('pas de moteur'));

    expect(() => triggerHaptic(8)).not.toThrow();
    expect(() => triggerHaptic([20, 35, 20])).not.toThrow();
  });
});

describe('écran allumé', () => {
  it('active au premier plan, relâche en arrière-plan et réactive au retour', async () => {
    const { unmount } = await render(<ScreenAwakeProbe />);

    await waitFor(() =>
      expect(KeepAwake.activateKeepAwakeAsync).toHaveBeenCalledWith(SCREEN_AWAKE_TAG)
    );
    expect(screen.getByTestId('awake-status')).toHaveTextContent('active');

    await act(async () => {
      appStateListener?.('background');
    });
    await waitFor(() =>
      expect(KeepAwake.deactivateKeepAwake).toHaveBeenCalledWith(SCREEN_AWAKE_TAG)
    );
    expect(screen.getByTestId('awake-status')).toHaveTextContent('paused');

    await act(async () => {
      appStateListener?.('active');
    });
    await waitFor(() => expect(KeepAwake.activateKeepAwakeAsync).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId('awake-status')).toHaveTextContent('active');

    unmount();
    await waitFor(() => expect(KeepAwake.deactivateKeepAwake).toHaveBeenCalledTimes(2));
  });

  it('relâche l’écran allumé au démontage du lecteur via playerFeedback', async () => {
    playerFeedback.setKeepAwake(true);
    await waitFor(() =>
      expect(KeepAwake.activateKeepAwakeAsync).toHaveBeenCalledWith(SCREEN_AWAKE_TAG)
    );

    playerFeedback.setKeepAwake(false);
    await waitFor(() =>
      expect(KeepAwake.deactivateKeepAwake).toHaveBeenCalledWith(SCREEN_AWAKE_TAG)
    );
  });

  it('conserve le maintien global quand le lecteur est démonté', async () => {
    const { unmount } = await render(<ScreenAwakeProbe />);
    await waitFor(() => expect(screen.getByTestId('awake-status')).toHaveTextContent('active'));
    expect(KeepAwake.activateKeepAwakeAsync).toHaveBeenCalledTimes(1);

    await act(async () => {
      playerFeedback.setKeepAwake(true);
      await Promise.resolve();
    });
    await act(async () => {
      playerFeedback.setKeepAwake(false);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(KeepAwake.deactivateKeepAwake).not.toHaveBeenCalled();
    expect(screen.getByTestId('awake-status')).toHaveTextContent('active');

    unmount();
    await waitFor(() => expect(KeepAwake.deactivateKeepAwake).toHaveBeenCalledTimes(1));
  });

  it('réessaie après un refus et revient actif', async () => {
    jest
      .mocked(KeepAwake.activateKeepAwakeAsync)
      .mockRejectedValueOnce(new Error('refus'))
      .mockResolvedValueOnce(undefined);

    await render(<ScreenAwakeProbe />);
    await waitFor(() => expect(screen.getByTestId('awake-status')).toHaveTextContent('error'));

    await act(async () => {
      retryScreenAwake();
    });

    await waitFor(() => expect(screen.getByTestId('awake-status')).toHaveTextContent('active'));
    expect(KeepAwake.activateKeepAwakeAsync).toHaveBeenCalledTimes(2);
  });

  it('ne réémet rien quand l’écran est déjà maintenu au premier plan', async () => {
    await render(<ScreenAwakeProbe />);
    await waitFor(() => expect(screen.getByTestId('awake-status')).toHaveTextContent('active'));

    const listener = jest.fn();
    const unsubscribe = subscribeScreenAwake(listener);
    await act(async () => {
      retryScreenAwake();
    });

    expect(listener).not.toHaveBeenCalled();
    expect(KeepAwake.activateKeepAwakeAsync).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('signale un appareil non pris en charge sans tenter d’activation', async () => {
    jest.mocked(KeepAwake.isAvailableAsync).mockResolvedValueOnce(false);

    await render(<ScreenAwakeProbe />);

    await waitFor(() =>
      expect(screen.getByTestId('awake-status')).toHaveTextContent('unavailable')
    );
    expect(KeepAwake.activateKeepAwakeAsync).not.toHaveBeenCalled();
    expect(screenAwakeStatusLabel('unavailable')).toBe('Indisponible sur cet appareil');
  });

  it('signale un module natif absent comme nécessitant un dev build', async () => {
    jest.mocked(KeepAwake.isAvailableAsync).mockRejectedValueOnce(new Error('module absent'));

    await render(<ScreenAwakeProbe />);

    await waitFor(() => expect(screen.getByTestId('awake-status')).toHaveTextContent('dev-build'));
    expect(KeepAwake.activateKeepAwakeAsync).not.toHaveBeenCalled();
    expect(screenAwakeStatusLabel('dev-build')).toBe('Nécessite un dev build');
  });

  it('expose des libellés cohérents pour chaque statut', () => {
    expect(screenAwakeStatusLabel('active')).toBe('Actif tant que l’app est ouverte');
    expect(screenAwakeStatusLabel('paused')).toBe('En pause · l’app est en arrière-plan');
    expect(screenAwakeStatusLabel('error')).toBe('Refusé · touche l’écran pour réessayer');
  });
});
