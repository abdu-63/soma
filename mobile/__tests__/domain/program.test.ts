import fs from 'node:fs';
import path from 'node:path';

import { CATALOG } from '../../src/domain/catalog';
import { ALL_EXERCISES, PROGRAM, SESSION_IDS } from '../../src/domain/program';
import { programSchema } from '../../src/domain/schemas';
import { totalSetsOf } from '../../src/domain/helpers';
import type { SessionId } from '../../src/domain/types';

const README_ROWS: readonly { name: string; file: string; session: SessionId }[] = [
  { name: 'Pompes', file: 'pompes.webp', session: 'A' },
  { name: 'Tractions (pronation)', file: 'tractions-pronation.webp', session: 'A' },
  { name: 'Dips entre deux chaises', file: 'dips.webp', session: 'A' },
  { name: 'Curl biceps haltère', file: 'curl.webp', session: 'A' },
  { name: 'Squat', file: 'squat.webp', session: 'A' },
  { name: 'Gainage', file: 'gainage.webp', session: 'A' },
  { name: 'Pompes déclinées', file: 'pompes-declinees.webp', session: 'A' },
  { name: 'Crunch latéral au sol', file: 'crunch-lateral.webp', session: 'A' },
  { name: 'Superman', file: 'superman.webp', session: 'A' },
  { name: 'Élévations mollets unilatérales', file: 'elevations-mollets.webp', session: 'A' },
  { name: 'Pompes diamant ou archer', file: 'pompes-diamant.webp', session: 'B' },
  { name: 'Rowing haltère un bras', file: 'rowing-haltere.webp', session: 'B' },
  { name: 'Élévations latérales haltère', file: 'elevations-laterales.webp', session: 'B' },
  { name: 'Extension triceps haltère', file: 'triceps.webp', session: 'B' },
  { name: 'Crunch au sol', file: 'crunch.webp', session: 'B' },
  { name: 'Relevés de jambes', file: 'releves-jambes.webp', session: 'B' },
  { name: 'Rotation russe au sol', file: 'rotation-russe.webp', session: 'B' },
  { name: 'Oiseau haltère un bras', file: 'oiseau-haltere.webp', session: 'B' },
  { name: 'Soulevé de terre roumain haltère', file: 'souleve-terre-roumain.webp', session: 'B' },
  { name: 'Curl marteau haltère', file: 'curl-marteau.webp', session: 'B' },
];

describe('PROGRAM', () => {
  it('contient deux séances de 10 exercices, 32 séries chacune', () => {
    expect(SESSION_IDS).toEqual(['A', 'B']);
    expect(PROGRAM.A.title).toBe('Séance A');
    expect(PROGRAM.B.title).toBe('Séance B');
    expect(PROGRAM.A.estimate).toBe(45);
    expect(PROGRAM.B.estimate).toBe(45);
    expect(PROGRAM.A.exercises).toHaveLength(10);
    expect(PROGRAM.B.exercises).toHaveLength(10);
    expect(totalSetsOf(PROGRAM.A)).toBe(32);
    expect(totalSetsOf(PROGRAM.B)).toBe(32);
    expect(ALL_EXERCISES).toHaveLength(20);
  });

  it('correspond exactement à la table du README (nom, fichier, séance, ordre)', () => {
    const flattened = SESSION_IDS.flatMap((session) =>
      PROGRAM[session].exercises.map((exercise) => ({
        name: exercise.name,
        file: path.basename(exercise.img),
        session,
      }))
    );
    expect(flattened).toEqual(README_ROWS);
  });

  it('utilise des identifiants uniques et des champs complets', () => {
    const ids = ALL_EXERCISES.map((exercise) => exercise.id);
    expect(new Set(ids).size).toBe(20);
    ALL_EXERCISES.forEach((exercise) => {
      expect(exercise.id).toMatch(/^[a-z0-9-]+$/);
      expect(exercise.img).toBe(`assets/${path.basename(exercise.img)}`);
      expect(exercise.alt.length).toBeGreaterThan(0);
      expect(exercise.muscles.length).toBeGreaterThan(0);
      expect(exercise.tip.length).toBeGreaterThan(0);
      expect(exercise.reps.length).toBeGreaterThan(0);
      expect(exercise.sets).toBeGreaterThan(0);
      expect(exercise.rest).toBeGreaterThan(0);
    });
  });

  it('ne livre que les 32 illustrations du catalogue, sans squat-bulgare.webp orphelin', () => {
    const files = fs
      .readdirSync(path.resolve(__dirname, '../../assets/exercises'))
      .filter((file) => !file.startsWith('.'))
      .sort();
    const expected = CATALOG.map((exercise) => path.basename(exercise.img ?? '')).sort();
    expect(files).toEqual(expected);
    expect(files).not.toContain('squat-bulgare.webp');
  });

  it('respecte le schéma Zod du programme', () => {
    expect(programSchema.parse(PROGRAM)).toEqual(PROGRAM);
  });
});
