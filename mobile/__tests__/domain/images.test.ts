import path from 'node:path';

import { EXERCISE_IMAGE_FILES, EXERCISE_IMAGES, getExerciseImage } from '../../src/domain/images';
import { ALL_EXERCISES } from '../../src/domain/program';

describe('illustrations des exercices', () => {
  it('mappe les 20 exercices du programme, sans orphelin', () => {
    const ids = ALL_EXERCISES.map((exercise) => exercise.id).sort();
    expect(Object.keys(EXERCISE_IMAGES).sort()).toEqual(ids);
    expect(EXERCISE_IMAGES).not.toHaveProperty('squat-bulgare');
  });

  it('associe chaque exercice au fichier exact désigné par ex.img', () => {
    const programFiles = ALL_EXERCISES.map((exercise) => path.basename(exercise.img)).sort();
    expect(Object.keys(EXERCISE_IMAGE_FILES).sort()).toEqual(programFiles);
    ALL_EXERCISES.forEach((exercise) => {
      const file = path.basename(exercise.img);
      expect(getExerciseImage(exercise.id)).toBe(EXERCISE_IMAGE_FILES[file]);
    });
  });

  it('renvoie une source définie pour chaque exercice connu', () => {
    ALL_EXERCISES.forEach((exercise) => {
      const image = getExerciseImage(exercise.id);
      expect(image).toBeDefined();
      expect(image).toBe(EXERCISE_IMAGES[exercise.id]);
    });
  });

  it('renvoie undefined pour un identifiant inconnu ou hérité du prototype', () => {
    expect(getExerciseImage('squat-bulgare')).toBeUndefined();
    expect(getExerciseImage('')).toBeUndefined();
    expect(getExerciseImage('toString')).toBeUndefined();
    expect(getExerciseImage('constructor')).toBeUndefined();
  });
});
