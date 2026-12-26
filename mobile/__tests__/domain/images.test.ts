import fs from 'node:fs';
import path from 'node:path';

import { CATALOG } from '../../src/domain/catalog';
import { EXERCISE_IMAGE_FILES, EXERCISE_IMAGES, getExerciseImage } from '../../src/domain/images';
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

describe('illustrations des exercices', () => {
  it('mappe les 32 exercices du catalogue, sans orphelin', () => {
    const ids = CATALOG.map((exercise) => exercise.id).sort();
    expect(ALL_EXERCISES).toHaveLength(20);
    expect(Object.keys(EXERCISE_IMAGES).sort()).toEqual(ids);
    expect(EXERCISE_IMAGES).not.toHaveProperty('squat-bulgare');
  });

  it('associe chaque exercice au fichier exact désigné par ex.img', () => {
    const catalogFiles = CATALOG.map((exercise) => path.basename(exercise.img ?? '')).sort();
    expect(Object.keys(EXERCISE_IMAGE_FILES).sort()).toEqual(catalogFiles);
    CATALOG.forEach((exercise) => {
      const img = exercise.img;
      expect(img).toBeDefined();
      if (!img) return;
      const file = path.basename(img);
      expect(getExerciseImage(exercise.id)).toBe(EXERCISE_IMAGE_FILES[file]);
    });
  });

  it('renvoie une source définie pour chaque exercice connu', () => {
    CATALOG.forEach((exercise) => {
      const image = getExerciseImage(exercise.id);
      expect(image).toBeDefined();
      expect(image).toBe(EXERCISE_IMAGES[exercise.id]);
    });
  });

  it('trouve un fichier présent dans assets/exercises pour chaque img du catalogue', () => {
    const catalogFiles = CATALOG.map((exercise) => path.basename(exercise.img ?? '')).sort();
    const diskFiles = fs
      .readdirSync(EXERCISES_DIR)
      .filter((file) => file.endsWith('.webp'))
      .sort();
    expect(diskFiles).toEqual(catalogFiles);
    CATALOG.forEach((exercise) => {
      const img = exercise.img;
      expect(img).toBeDefined();
      if (!img) return;
      const filePath = path.join(EXERCISES_DIR, path.basename(img));
      expect(fs.existsSync(filePath)).toBe(true);
      expect(fs.statSync(filePath).size).toBeGreaterThan(0);
    });
  });

  it('conserve les 20 fichiers d’origine dans assets/exercises', () => {
    expect(ORIGINAL_FILES).toHaveLength(ALL_EXERCISES.length);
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
