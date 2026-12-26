import crunchLateral from '../../assets/exercises/crunch-lateral.webp';
import crunch from '../../assets/exercises/crunch.webp';
import curlMarteau from '../../assets/exercises/curl-marteau.webp';
import curl from '../../assets/exercises/curl.webp';
import dips from '../../assets/exercises/dips.webp';
import elevationsLaterales from '../../assets/exercises/elevations-laterales.webp';
import elevationsMollets from '../../assets/exercises/elevations-mollets.webp';
import gainage from '../../assets/exercises/gainage.webp';
import oiseauHaltere from '../../assets/exercises/oiseau-haltere.webp';
import pompesDeclinees from '../../assets/exercises/pompes-declinees.webp';
import pompesDiamant from '../../assets/exercises/pompes-diamant.webp';
import pompes from '../../assets/exercises/pompes.webp';
import relevesJambes from '../../assets/exercises/releves-jambes.webp';
import rotationRusse from '../../assets/exercises/rotation-russe.webp';
import rowingHaltere from '../../assets/exercises/rowing-haltere.webp';
import souleveTerreRoumain from '../../assets/exercises/souleve-terre-roumain.webp';
import squat from '../../assets/exercises/squat.webp';
import superman from '../../assets/exercises/superman.webp';
import tractionsPronation from '../../assets/exercises/tractions-pronation.webp';
import triceps from '../../assets/exercises/triceps.webp';

import { CATALOG } from './catalog';

export const EXERCISE_IMAGE_FILES: Readonly<Record<string, number>> = {
  'crunch-lateral.webp': crunchLateral,
  'crunch.webp': crunch,
  'curl-marteau.webp': curlMarteau,
  'curl.webp': curl,
  'dips.webp': dips,
  'elevations-laterales.webp': elevationsLaterales,
  'elevations-mollets.webp': elevationsMollets,
  'gainage.webp': gainage,
  'oiseau-haltere.webp': oiseauHaltere,
  'pompes-declinees.webp': pompesDeclinees,
  'pompes-diamant.webp': pompesDiamant,
  'pompes.webp': pompes,
  'releves-jambes.webp': relevesJambes,
  'rotation-russe.webp': rotationRusse,
  'rowing-haltere.webp': rowingHaltere,
  'souleve-terre-roumain.webp': souleveTerreRoumain,
  'squat.webp': squat,
  'superman.webp': superman,
  'tractions-pronation.webp': tractionsPronation,
  'triceps.webp': triceps,
};

function imageFileOf(imagePath: string): string {
  return imagePath.replace(/^assets\//, '');
}

function resolveImageSource(imagePath: string): number | undefined {
  const file = imageFileOf(imagePath);
  return Object.prototype.hasOwnProperty.call(EXERCISE_IMAGE_FILES, file)
    ? EXERCISE_IMAGE_FILES[file]
    : undefined;
}

export const EXERCISE_IMAGES: Readonly<Record<string, number>> = CATALOG.reduce<
  Record<string, number>
>((mapping, exercise) => {
  if (!exercise.img) return mapping;
  const source = resolveImageSource(exercise.img);
  if (source !== undefined) mapping[exercise.id] = source;
  return mapping;
}, {});

/**
 * Source de l'illustration d'un exercice, ou `undefined` si aucune image n'est
 * disponible : l'interface affiche alors son fallback (icône / placeholder).
 */
export function getExerciseImage(exerciseId: string): number | undefined {
  return Object.prototype.hasOwnProperty.call(EXERCISE_IMAGES, exerciseId)
    ? EXERCISE_IMAGES[exerciseId]
    : undefined;
}

export function hasExerciseImage(exerciseId: string): boolean {
  return getExerciseImage(exerciseId) !== undefined;
}
