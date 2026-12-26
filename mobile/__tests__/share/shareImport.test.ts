import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  MAX_USER_PROGRAMS,
  PRESET_PROGRAM_NAME,
  PROGRAM_ERRORS,
  RETIRED_EXERCISE_NAME,
  appStateSchema,
  customProgramSchema,
  defaultAppState,
  findCatalogExercise,
  resolveWorkoutSession,
  type CustomProgram,
  type CustomProgramSession,
} from '@/domain';
import {
  SHARE_IMPORT_STORAGE_KEY,
  SHARE_PAYLOAD_ERRORS,
  ShareService,
  buildImportedProgram,
  uniqueImportedProgramName,
} from '@/share';
import { clearAllData, importSharedProgram } from '@/screens/appState';
import { stateStore } from '@/storage';

import { createGrantedConsentStorage } from '../../test-utils/legal';
import { SAMPLE_PAYLOAD, createFakeShareCloud } from '../../test-utils/share';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

const NOW = Date.UTC(2026, 11, 26, 12, 0, 0);

function makeExisting(name = 'Existant', id = 'prog-existant'): CustomProgram {
  const session: CustomProgramSession = {
    id: 'session-1',
    name: 'Séance A',
    exercises: [{ id: 'ex-1', exerciseId: 'squat', sets: 4, reps: '8', rest: 120 }],
  };
  return { id, name, sessions: [session], createdAt: 100, updatedAt: 200 };
}

describe('buildImportedProgram — import en copie (P4.2)', () => {
  it('crée un nouveau programme valide avec identifiants locaux sans modifier les existants', () => {
    const existing = [makeExisting()];
    const snapshot = JSON.stringify(existing);
    const result = buildImportedProgram(existing, SAMPLE_PAYLOAD, NOW);
    expect(result.ok).toBe(true);
    if (!result.ok || !result.program) return;
    expect(result.programs).toHaveLength(2);
    expect(result.programs[0]).toBe(existing[0]);
    expect(JSON.stringify([existing[0]])).toBe(snapshot);

    const program = result.program;
    expect(program.id).toBe(`prog-${NOW.toString(36)}`);
    expect(program.id).not.toBe('prog-existant');
    expect(program.name).toBe('Programme partagé');
    expect(program.createdAt).toBe(NOW);
    expect(program.updatedAt).toBe(NOW);
    expect(program.sessions).toEqual([
      {
        id: 'session-1',
        name: 'Séance A',
        exercises: [
          { id: 'ex-1', exerciseId: 'squat', sets: 4, reps: '8', rest: 120 },
          { id: 'ex-2', exerciseId: 'pompes', sets: 3, reps: '10-12', rest: 60 },
        ],
      },
      {
        id: 'session-2',
        name: 'Séance B',
        exercises: [
          { id: 'ex-1', exerciseId: 'tractions-pronation', sets: 3, reps: '8', rest: 90 },
        ],
      },
    ]);
    expect(customProgramSchema.safeParse(program).success).toBe(true);
    expect(resolveWorkoutSession(program.id, 'session-1', result.programs)).not.toBeNull();
  });

  it('suffixe le nom en cas de collision (programme existant, prédéfini, longueur max)', () => {
    const programs = [
      makeExisting('Programme partagé', 'prog-1'),
      makeExisting('Programme partagé (2)', 'prog-2'),
      makeExisting(PRESET_PROGRAM_NAME, 'prog-3'),
    ];
    expect(uniqueImportedProgramName('Programme partagé', programs)).toBe('Programme partagé (3)');
    expect(uniqueImportedProgramName(PRESET_PROGRAM_NAME, [])).toBe(`${PRESET_PROGRAM_NAME} (2)`);
    expect(uniqueImportedProgramName('Libre', programs)).toBe('Libre');

    const longName = 'x'.repeat(60);
    const suffixed = uniqueImportedProgramName(longName, [makeExisting(longName, 'prog-4')]);
    expect(suffixed.length).toBeLessThanOrEqual(60);
    expect(suffixed.endsWith('(2)')).toBe(true);
  });

  it('génère un identifiant de programme distinct même à horodatage identique', () => {
    const first = buildImportedProgram([], SAMPLE_PAYLOAD, NOW);
    expect(first.ok).toBe(true);
    if (!first.ok || !first.programs) return;
    const second = buildImportedProgram(first.programs, SAMPLE_PAYLOAD, NOW);
    expect(second.ok).toBe(true);
    if (!second.ok || !second.program) return;
    expect(second.program.id).toBe(`${first.program?.id}-2`);
    expect(second.program.name).toBe('Programme partagé (2)');
  });

  it('respecte la limite de 20 programmes personnalisés', () => {
    const programs = Array.from({ length: MAX_USER_PROGRAMS }, (_, index) =>
      makeExisting(`Programme ${index + 1}`, `prog-${index + 1}`)
    );
    expect(buildImportedProgram(programs, SAMPLE_PAYLOAD, NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.maxPrograms,
    });
  });

  it('rejette un payload invalide (null, sans séance, doublon, bornes)', () => {
    expect(buildImportedProgram([], null, NOW)).toEqual({
      ok: false,
      error: SHARE_PAYLOAD_ERRORS.invalid,
    });
    const invalidPayloads: unknown[] = [
      { version: 1, programName: 'Sans séance', sessions: [] },
      {
        version: 1,
        programName: 'Doublon exercice',
        sessions: [
          {
            name: 'Séance A',
            exercises: [
              { exerciseId: 'squat', sets: 3, reps: '10', rest: 60 },
              { exerciseId: 'squat', sets: 4, reps: '8', rest: 60 },
            ],
          },
        ],
      },
      {
        version: 1,
        programName: 'Doublon séance',
        sessions: [
          { name: 'Séance A', exercises: [] },
          { name: ' séance a ', exercises: [] },
        ],
      },
      {
        version: 1,
        programName: 'Bornes',
        sessions: [
          {
            name: 'Séance A',
            exercises: [{ exerciseId: 'squat', sets: 11, reps: '10', rest: 60 }],
          },
        ],
      },
    ];
    for (const payload of invalidPayloads) {
      expect(buildImportedProgram([], payload, NOW)).toEqual({
        ok: false,
        error: SHARE_PAYLOAD_ERRORS.invalid,
      });
    }
  });

  it('conserve un exercice retiré du catalogue avec le fallback du domaine', () => {
    const result = buildImportedProgram(
      [],
      {
        version: 1,
        programName: 'Programme récent',
        sessions: [
          {
            name: 'Séance A',
            exercises: [
              { exerciseId: 'invente', sets: 3, reps: '10', rest: 60 },
              { exerciseId: 'squat', sets: 4, reps: '8', rest: 120 },
            ],
          },
        ],
      },
      NOW
    );
    expect(result.ok).toBe(true);
    if (!result.ok || !result.program) return;
    expect(customProgramSchema.safeParse(result.program).success).toBe(true);
    expect(result.program.sessions[0]?.exercises[0]?.exerciseId).toBe('invente');
    const resolved = resolveWorkoutSession(result.program.id, 'session-1', result.programs);
    expect(resolved).not.toBeNull();
    expect(resolved?.exercises[0]?.name).toBe(RETIRED_EXERCISE_NAME);
    expect(resolved?.exercises[1]?.name).toBe(findCatalogExercise('squat')?.name);
  });
});

describe('importSharedProgram — action de magasin', () => {
  beforeEach(async () => {
    stateStore.setState(defaultAppState());
    await stateStore.flush();
  });

  it('persiste la copie dans stateStore avec un état valide sans toucher au programme existant', async () => {
    const existing = makeExisting('Mon programme', 'prog-existant');
    stateStore.setState({ ...defaultAppState(), programs: [existing] });

    const result = importSharedProgram(SAMPLE_PAYLOAD, NOW);
    expect(result.ok).toBe(true);
    if (!result.ok || !result.program) return;

    const state = stateStore.getState();
    expect(state.programs).toHaveLength(2);
    expect(state.programs[0]).toEqual(existing);
    expect(state.programs[1]).toEqual(result.program);
    expect(appStateSchema.safeParse(state).success).toBe(true);
    expect(state.selectedProgramId).toBe('full-body-maison');

    // Un second import crée une autre copie suffixée, toujours sans écraser l'existant.
    const second = importSharedProgram(SAMPLE_PAYLOAD, NOW);
    expect(second.ok).toBe(true);
    if (!second.ok || !second.program) return;
    expect(second.program.name).toBe('Programme partagé (2)');
    expect(stateStore.getState().programs).toHaveLength(3);
  });

  it('refuse le 21e programme avec le message de limite', () => {
    const programs = Array.from({ length: MAX_USER_PROGRAMS }, (_, index) =>
      makeExisting(`Programme ${index + 1}`, `prog-${index + 1}`)
    );
    stateStore.setState({ ...defaultAppState(), programs });
    const result = importSharedProgram(SAMPLE_PAYLOAD, NOW);
    expect(result).toEqual({ ok: false, error: PROGRAM_ERRORS.maxPrograms });
    expect(stateStore.getState().programs).toHaveLength(MAX_USER_PROGRAMS);
  });

  it('la copie importée reste utilisable même si le partage est révoqué ensuite', async () => {
    const fake = createFakeShareCloud({ userId: 'user-1', now: () => NOW });
    const storage = createGrantedConsentStorage({}, 'user-1', NOW);
    const service = new ShareService(fake.client, {
      storage,
      now: () => NOW,
      siteUrl: 'https://soma.example.fr',
    });
    const seeded = fake.seedShare();
    const resolved = await service.resolveShare(seeded.token);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;

    const imported = importSharedProgram(resolved.preview.payload, NOW);
    expect(imported.ok).toBe(true);
    if (!imported.ok || !imported.program) return;
    await service.completeImport(resolved.preview, imported.program.id);
    expect(fake.state.imports).toHaveLength(1);

    // Révocation côté créateur : nouveaux imports et résolution refusés.
    const ownerService = new ShareService(fake.client, { storage, now: () => NOW });
    expect(await ownerService.revokeShare(seeded.shareId)).toEqual({ ok: true });
    expect(await service.resolveShare(seeded.token)).toMatchObject({
      ok: false,
      code: 'invalid_link',
    });

    // La copie locale reste intacte et jouable.
    const program = stateStore.getState().programs.find((item) => item.id === imported.program?.id);
    expect(program).toBeDefined();
    expect(customProgramSchema.safeParse(program).success).toBe(true);
    expect(
      resolveWorkoutSession(program?.id ?? '', 'session-1', stateStore.getState().programs)
    ).not.toBeNull();
  });

  it('« Effacer mes données » supprime aussi les traces locales d’import de partages', async () => {
    const removeItem = AsyncStorage.removeItem as jest.Mock;
    removeItem.mockClear();
    stateStore.setState({ ...defaultAppState(), programs: [makeExisting()] });
    await clearAllData();
    expect(stateStore.getState().programs).toHaveLength(0);
    expect(removeItem).toHaveBeenCalledWith(SHARE_IMPORT_STORAGE_KEY);
  });
});
