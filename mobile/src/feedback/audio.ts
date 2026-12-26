import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';

import celebrationChime from '../../assets/sounds/celebration-chime.wav';
import restChime from '../../assets/sounds/rest-chime.wav';

/**
 * Carillons du lecteur (repris de la PWA : deux tons pour la fin de repos,
 * quatre tons pour fêter la fin de séance). Les fichiers WAV locaux sont
 * synthétisés en interne (sinusoïdes, enveloppe exponentielle, aucune source
 * tierce) car `expo-audio` ne propose pas de génération de tons à la volée.
 *
 * Synthèse des WAV (44,1 kHz, mono, 16 bits, crête ~0,259 avant volume) :
 * - `rest-chime.wav` : 659,25 Hz puis 880 Hz, espacement 110 ms, attaque 25 ms,
 *   décroissance 550 ms, durée totale 0,71 s ;
 * - `celebration-chime.wav` : 523,25 / 659,25 / 783,99 / 1046,5 Hz, même
 *   enveloppe et même espacement, durée totale 0,93 s.
 * La PWA visait une crête ~0,085 : `CHIME_VOLUME` ≈ 0,35 ramène le WAV
 * (0,259 × 0,35 ≈ 0,091) au même niveau qu'elle.
 */

const CHIME_VOLUME = 0.35;

type ChimeKind = 'rest' | 'celebrate';

let players: Partial<Record<ChimeKind, AudioPlayer>> = {};
let audioModePromise: Promise<void> | null = null;

function configureAudioMode(): void {
  if (audioModePromise) return;
  try {
    audioModePromise = Promise.resolve(
      setAudioModeAsync({
        playsInSilentMode: true,
        interruptionMode: 'mixWithOthers',
      })
    ).catch(() => {
      // Session audio indisponible : le carillon sera silencieux, sans plantage.
      audioModePromise = null;
    });
  } catch {
    audioModePromise = null;
  }
}

function ensurePlayer(kind: ChimeKind): AudioPlayer | null {
  const existing = players[kind];
  if (existing) return existing;
  try {
    const player = createAudioPlayer(kind === 'celebrate' ? celebrationChime : restChime);
    player.volume = CHIME_VOLUME;
    players[kind] = player;
    return player;
  } catch {
    return null;
  }
}

function restartPlayer(player: AudioPlayer): void {
  try {
    if (player.playing) {
      player.pause();
    }
    if (player.currentTime > 0) {
      void Promise.resolve(player.seekTo(0))
        .then(() => {
          try {
            player.play();
          } catch {
            // Lecture refusée par le système : on ignore.
          }
        })
        .catch(() => {
          try {
            player.play();
          } catch {
            // Lecture refusée par le système : on ignore.
          }
        });
      return;
    }
    player.play();
  } catch {
    // Audio indisponible : aucun crash.
  }
}

/** Prépare le moteur audio (session + joueurs) dès le premier geste utilisateur. */
export function primeChimeAudio(soundEnabled: boolean): void {
  if (!soundEnabled) return;
  configureAudioMode();
  ensurePlayer('rest');
  ensurePlayer('celebrate');
}

/** Joue le carillon choisi si le son est activé dans les réglages. */
export function playChimeSound(celebrate: boolean, soundEnabled: boolean): void {
  if (!soundEnabled) return;
  configureAudioMode();
  const player = ensurePlayer(celebrate ? 'celebrate' : 'rest');
  if (!player) return;
  const modeReady = audioModePromise ?? Promise.resolve();
  void modeReady.then(() => restartPlayer(player));
}

/** Libère les joueurs (utile aux tests et au rechargement à chaud). */
export function resetChimeAudio(): void {
  for (const player of Object.values(players)) {
    try {
      player?.remove();
    } catch {
      // Déjà libéré.
    }
  }
  players = {};
  audioModePromise = null;
}
