import fs from 'node:fs';
import path from 'node:path';

import { CATALOG } from '../../src/domain/catalog';
import { ALL_EXERCISES, PROGRAM, SESSION_IDS } from '../../src/domain/program';
import { programSchema } from '../../src/domain/schemas';
import { totalSetsOf } from '../../src/domain/helpers';
import type { SessionId } from '../../src/domain/types';

const README_ROWS: readonly { name: string; file: string; session: SessionId }[] = [
  { name: 'Pompes', file: 'pompes.webp', session: 'A' },
  { name: 'Pompes inclinées', file: 'pompes-inclinees.webp', session: 'A' },
  { name: 'Dips entre chaises', file: 'dips.webp', session: 'A' },
  { name: 'Pompes diamant', file: 'pompes-diamant.webp', session: 'A' },
  { name: 'Élévations latérales', file: 'elevations-laterales.webp', session: 'A' },
  { name: 'Relevés de jambes', file: 'releves-jambes.webp', session: 'A' },
  { name: 'Crunch au sol', file: 'crunch.webp', session: 'A' },
  { name: 'Suspension à la barre', file: 'dead-hang-main.webp', session: 'B' },
  { name: 'Tractions scapulaires', file: 'scapular-pull-ups-start.webp', session: 'B' },
  { name: 'Tractions', file: 'tractions-pronation.webp', session: 'B' },
  { name: 'Tractions négatives', file: 'negative-pull-ups-start.webp', session: 'B' },
  { name: 'Rowing haltère un bras', file: 'rowing-haltere.webp', session: 'B' },
  { name: 'Curl haltère', file: 'curl.webp', session: 'B' },
  { name: 'Hollow hold', file: 'hollow-body-hold-main.webp', session: 'B' },
  { name: 'Pompes inclinées', file: 'pompes-inclinees.webp', session: 'C' },
  { name: 'Pike push-ups', file: 'pike-push-ups-start.webp', session: 'C' },
  { name: 'Pompes archer', file: 'archer-push-ups-start.webp', session: 'C' },
  { name: 'Extension triceps au-dessus de la tête', file: 'triceps.webp', session: 'C' },
  { name: 'Élévations latérales', file: 'elevations-laterales.webp', session: 'C' },
  { name: 'Rotation russe', file: 'rotation-russe.webp', session: 'C' },
  { name: 'Gainage latéral', file: 'side-plank-main.webp', session: 'C' },
  { name: 'Tractions (pronation)', file: 'tractions-pronation.webp', session: 'D' },
  { name: 'Rowing haltère un bras', file: 'rowing-haltere.webp', session: 'D' },
  { name: 'Oiseau haltère', file: 'oiseau-haltere.webp', session: 'D' },
  { name: 'Superman', file: 'superman.webp', session: 'D' },
  { name: 'Curl marteau', file: 'curl-marteau.webp', session: 'D' },
  { name: 'Relevés de genoux suspendu', file: 'hanging-knee-raise-start.webp', session: 'D' },
];

describe('PROGRAM', () => {
  it('contient quatre séances Push / Pull et 24 exercices distincts', () => {
    expect(SESSION_IDS).toEqual(['A', 'B', 'C', 'D']);
    expect(PROGRAM.A.title).toBe('Push A');
    expect(PROGRAM.B.title).toBe('Pull A');
    expect(PROGRAM.C.title).toBe('Push B');
    expect(PROGRAM.D.title).toBe('Pull B');
    expect(PROGRAM.A.estimate).toBe(40);
    expect(PROGRAM.B.estimate).toBe(50);
    expect(PROGRAM.C.estimate).toBe(40);
    expect(PROGRAM.D.estimate).toBe(35);
    expect(PROGRAM.A.exercises).toHaveLength(7);
    expect(PROGRAM.B.exercises).toHaveLength(7);
    expect(PROGRAM.C.exercises).toHaveLength(7);
    expect(PROGRAM.D.exercises).toHaveLength(6);
    expect(totalSetsOf(PROGRAM.A)).toBe(22);
    expect(totalSetsOf(PROGRAM.B)).toBe(23);
    expect(totalSetsOf(PROGRAM.C)).toBe(22);
    expect(totalSetsOf(PROGRAM.D)).toBe(19);
    expect(ALL_EXERCISES).toHaveLength(24);
  });

  it('correspond exactement à la table du README (nom, fichier, séance, ordre)', () => {
    const flattened = SESSION_IDS.flatMap((session) =>
      PROGRAM[session].exercises.map((exercise) => ({
        name: exercise.name,
        file: exercise.img ? path.basename(exercise.img) : '',
        session,
      }))
    );
    expect(flattened).toEqual(README_ROWS);
  });

  it('utilise des identifiants uniques et des champs complets', () => {
    const ids = ALL_EXERCISES.map((exercise) => exercise.id);
    expect(new Set(ids).size).toBe(24);
    ALL_EXERCISES.forEach((exercise) => {
      expect(exercise.id).toMatch(/^[a-z0-9-]+$/);
      if (exercise.img) {
        expect(exercise.img).toBe(`assets/${path.basename(exercise.img)}`);
      }
      if (exercise.imgPeak) {
        expect(exercise.imgPeak).toBe(`assets/${path.basename(exercise.imgPeak)}`);
        expect(exercise.img).toBeDefined();
      }
      expect(exercise.alt.length).toBeGreaterThan(0);
      expect(exercise.muscles.length).toBeGreaterThan(0);
      expect(exercise.tip.length).toBeGreaterThan(0);
      expect(exercise.reps.length).toBeGreaterThan(0);
      expect(exercise.sets).toBeGreaterThan(0);
      expect(exercise.rest).toBeGreaterThan(0);
    });
    ALL_EXERCISES.forEach((exercise) => {
      expect(exercise.img).toBeDefined();
    });
  });

  it('ne livre que les illustrations référencées par le catalogue, sans squat-bulgare.webp orphelin', () => {
    expect(ALL_EXERCISES.length).toBe(24);
    const files = fs
      .readdirSync(path.resolve(__dirname, '../../assets/exercises'))
      .filter((file) => !file.startsWith('.'))
      .sort();
    const expected = [
      ...new Set(
        CATALOG.flatMap((exercise) =>
          [exercise.img, exercise.imgPeak]
            .filter((value): value is string => Boolean(value))
            .map((value) => path.basename(value))
        )
      ),
    ].sort();
    expect(files).toEqual(expected);
    expect(files).not.toContain('squat-bulgare.webp');
  });

  it('respecte le schéma Zod du programme', () => {
    expect(programSchema.parse(PROGRAM)).toEqual(PROGRAM);
  });
});
