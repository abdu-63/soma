import fs from 'node:fs';
import path from 'node:path';

import { CATALOG } from '../../src/domain/catalog';
import {
  EXERCISE_IMAGE_FILES,
  EXERCISE_IMAGES,
  EXERCISE_PEAK_IMAGES,
  getExerciseImage,
  getExerciseImages,
} from '../../src/domain/images';
import { ALL_EXERCISES } from '../../src/domain/program';

const EXERCISES_DIR = path.resolve(__dirname, '../../assets/exercises');
const ORIGINAL_FILES = [
  'pompes.webp',
  'tractions-pronation.webp',
  'dips.webp',
  'curl.webp',
  'squat.webp',
  'gainage.webp',
  'pompes-declinees.webp',
  'crunch-lateral.webp',
  'superman.webp',
  'elevations-mollets.webp',
  'pompes-diamant.webp',
  'rowing-haltere.webp',
  'elevations-laterales.webp',
  'triceps.webp',
  'crunch.webp',
  'releves-jambes.webp',
  'rotation-russe.webp',
  'oiseau-haltere.webp',
  'souleve-terre-roumain.webp',
  'curl-marteau.webp',
];

function catalogReferencedFiles(): string[] {
  return [
    ...new Set(
      CATALOG.flatMap((exercise) =>
        [exercise.img, exercise.imgPeak]
          .filter((value): value is string => Boolean(value))
          .map((value) => path.basename(value))
      )
    ),
  ].sort();
}

describe('illustrations des exercices', () => {
  it('mappe tous les exercices illustrés du catalogue, sans orphelin', () => {
    const ids = CATALOG.filter((exercise) => exercise.img)
      .map((exercise) => exercise.id)
      .sort();
    expect(ALL_EXERCISES).toHaveLength(24);
    expect(Object.keys(EXERCISE_IMAGES).sort()).toEqual(ids);
    expect(EXERCISE_IMAGES).not.toHaveProperty('squat-bulgare');
    expect(EXERCISE_IMAGES).not.toHaveProperty('y-au-sol');
  });

  it('associe chaque exercice au fichier exact désigné par ex.img', () => {
    expect(Object.keys(EXERCISE_IMAGE_FILES).sort()).toEqual(catalogReferencedFiles());
    CATALOG.forEach((exercise) => {
      if (!exercise.img) return;
      const file = path.basename(exercise.img);
      expect(getExerciseImage(exercise.id)).toBe(EXERCISE_IMAGE_FILES[file]);
      if (exercise.imgPeak) {
        const peakFile = path.basename(exercise.imgPeak);
        expect(EXERCISE_PEAK_IMAGES[exercise.id]).toBe(EXERCISE_IMAGE_FILES[peakFile]);
      }
    });
  });

  it('renvoie une source définie pour chaque exercice illustré et les paires start/peak', () => {
    CATALOG.forEach((exercise) => {
      const image = getExerciseImage(exercise.id);
      const images = getExerciseImages(exercise.id);
      if (!exercise.img) {
        expect(image).toBeUndefined();
        expect(images).toBeUndefined();
        return;
      }
      expect(image).toBeDefined();
      expect(image).toBe(EXERCISE_IMAGES[exercise.id]);
      expect(images?.start).toBe(image);
      if (exercise.imgPeak) {
        expect(images?.peak).toBe(EXERCISE_PEAK_IMAGES[exercise.id]);
      } else {
        expect(images?.peak).toBeUndefined();
      }
    });
    expect(getExerciseImages('push-up')).toEqual({
      start: EXERCISE_IMAGE_FILES['pompes.webp'],
    });
    expect(getExerciseImages('pompes-inclinees')).toEqual({
      start: EXERCISE_IMAGE_FILES['pompes-inclinees.webp'],
    });
    expect(getExerciseImages('dead-hang')).toEqual({
      start: EXERCISE_IMAGE_FILES['dead-hang-main.webp'],
    });
  });

  it('trouve un fichier présent dans assets/exercises pour chaque img du catalogue', () => {
    const diskFiles = fs
      .readdirSync(EXERCISES_DIR)
      .filter((file) => file.endsWith('.webp'))
      .sort();
    expect(diskFiles).toEqual(catalogReferencedFiles());
    CATALOG.forEach((exercise) => {
      [exercise.img, exercise.imgPeak].forEach((img) => {
        if (!img) return;
        const filePath = path.join(EXERCISES_DIR, path.basename(img));
        expect(fs.existsSync(filePath)).toBe(true);
        expect(fs.statSync(filePath).size).toBeGreaterThan(0);
      });
    });
  });

  it('conserve les 20 fichiers historiques archivés dans le catalogue', () => {
    expect(ORIGINAL_FILES).toHaveLength(20);
    ORIGINAL_FILES.forEach((file) => {
      const filePath = path.join(EXERCISES_DIR, file);
      expect(fs.existsSync(filePath)).toBe(true);
      expect(fs.statSync(filePath).size).toBeGreaterThan(0);
    });
  });

  it('renvoie undefined pour un identifiant inconnu ou hérité du prototype', () => {
    expect(getExerciseImage('squat-bulgare')).toBeUndefined();
    expect(getExerciseImage('')).toBeUndefined();
    expect(getExerciseImage('toString')).toBeUndefined();
    expect(getExerciseImage('constructor')).toBeUndefined();
  });
});
