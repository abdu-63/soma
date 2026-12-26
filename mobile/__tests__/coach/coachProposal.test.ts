import {
  COACH_PROPOSAL_ERRORS,
  clearCoachCreatorDraft,
  proposalToSessionDraft,
  readCoachCreatorDraft,
  resolveCoachProposal,
  storeCoachCreatorDraft,
  validateCoachProposal,
  type CoachSessionProposal,
} from '@/coach';
import {
  CATALOG,
  PROGRAM_ERRORS,
  createSession,
  defaultAppState,
  type CustomProgram,
} from '@/domain';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

function validProposal(overrides: Partial<CoachSessionProposal> = {}): CoachSessionProposal {
  return {
    type: 'program_session_proposal',
    name: 'Jambes maison',
    exercises: [
      { exerciseId: 'squat', sets: 4, reps: '8-12', rest: 90 },
      { exerciseId: 'fentes', sets: 3, reps: '10-12 par jambe', rest: 60 },
    ],
    ...overrides,
  };
}

describe('validation Zod des propositions de séance du coach (P5.3)', () => {
  it('accepte une proposition valide du catalogue et convertit les reps numériques', () => {
    const result = validateCoachProposal({
      ...validProposal(),
      exercises: [{ exerciseId: 'squat', sets: 4, reps: 10, rest: 90 }],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.proposal.name).toBe('Jambes maison');
      expect(result.proposal.exercises[0]).toEqual({
        exerciseId: 'squat',
        sets: 4,
        reps: '10',
        rest: 90,
      });
    }
  });

  it('rejette un exercice inventé ou hors catalogue local', () => {
    const unknown = validateCoachProposal({
      ...validProposal(),
      exercises: [{ exerciseId: 'exercice-invente', sets: 3, reps: '10', rest: 60 }],
    });
    expect(unknown).toEqual({ ok: false, reason: COACH_PROPOSAL_ERRORS.unknownExercise });

    const subset = new Set(['squat']);
    const outsideSubset = validateCoachProposal(validProposal(), subset);
    expect(outsideSubset).toEqual({ ok: false, reason: COACH_PROPOSAL_ERRORS.unknownExercise });
    expect(validateCoachProposal(validProposal(), new Set(CATALOG.map((e) => e.id))).ok).toBe(true);
  });

  it('rejette les bornes hors limites (exercices, séries, reps, repos)', () => {
    const cases: unknown[] = [
      {
        ...validProposal(),
        exercises: [],
      },
      {
        ...validProposal(),
        exercises: Array.from({ length: 16 }, (_, index) => ({
          exerciseId: `ex-${index}`,
          sets: 3,
          reps: '10',
          rest: 60,
        })),
      },
      {
        ...validProposal(),
        exercises: [{ exerciseId: 'squat', sets: 0, reps: '10', rest: 60 }],
      },
      {
        ...validProposal(),
        exercises: [{ exerciseId: 'squat', sets: 11, reps: '10', rest: 60 }],
      },
      {
        ...validProposal(),
        exercises: [{ exerciseId: 'squat', sets: 3, reps: '', rest: 60 }],
      },
      {
        ...validProposal(),
        exercises: [{ exerciseId: 'squat', sets: 3, reps: 'x'.repeat(31), rest: 60 }],
      },
      {
        ...validProposal(),
        exercises: [{ exerciseId: 'squat', sets: 3, reps: '10', rest: -1 }],
      },
      {
        ...validProposal(),
        exercises: [{ exerciseId: 'squat', sets: 3, reps: '10', rest: 301 }],
      },
      { ...validProposal(), type: 'autre' },
      { ...validProposal(), name: '   ' },
      { ...validProposal(), extra: true },
      'pas-un-objet',
      null,
    ];
    for (const candidate of cases) {
      const result = validateCoachProposal(candidate);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe(COACH_PROPOSAL_ERRORS.invalid);
    }

    const max = validateCoachProposal({
      ...validProposal(),
      exercises: Array.from({ length: 15 }, (_, index) => ({
        exerciseId: `ex-${index}`,
        sets: 10,
        reps: '30',
        rest: 300,
      })),
    });
    // Bornes extrêmes valides côté schéma ; échoue seulement sur le catalogue.
    expect(max).toEqual({ ok: false, reason: COACH_PROPOSAL_ERRORS.unknownExercise });
  });

  it('rejette les doublons d’exercice avec un message dédié', () => {
    const duplicate = validateCoachProposal({
      ...validProposal(),
      exercises: [
        { exerciseId: 'squat', sets: 3, reps: '10', rest: 60 },
        { exerciseId: 'squat', sets: 4, reps: '8', rest: 90 },
      ],
    });
    expect(duplicate).toEqual({ ok: false, reason: COACH_PROPOSAL_ERRORS.duplicateExercise });
  });

  it('ignore proprement une proposition invalide dans les métadonnées et signale l’erreur', () => {
    expect(resolveCoachProposal({ proposal: null })).toEqual({
      proposal: null,
      invalid: false,
      reason: null,
    });
    expect(resolveCoachProposal({})).toEqual({ proposal: null, invalid: false, reason: null });
    expect(resolveCoachProposal({ proposal: null, proposalInvalid: true })).toEqual({
      proposal: null,
      invalid: true,
      reason: COACH_PROPOSAL_ERRORS.invalid,
    });
    expect(resolveCoachProposal('texte')).toEqual({
      proposal: null,
      invalid: false,
      reason: null,
    });

    const valid = resolveCoachProposal({ proposal: validProposal() });
    expect(valid.invalid).toBe(false);
    expect(valid.proposal?.name).toBe('Jambes maison');

    const invalidJsonShape = resolveCoachProposal({ proposal: { type: 'x' } });
    expect(invalidJsonShape.proposal).toBeNull();
    expect(invalidJsonShape.invalid).toBe(true);
    expect(invalidJsonShape.reason).toBe(COACH_PROPOSAL_ERRORS.invalid);

    const unknown = resolveCoachProposal({
      proposal: {
        ...validProposal(),
        exercises: [{ exerciseId: 'inconnu', sets: 3, reps: '10', rest: 60 }],
      },
    });
    expect(unknown.invalid).toBe(true);
    expect(unknown.reason).toBe(COACH_PROPOSAL_ERRORS.unknownExercise);
  });

  it('convertit une proposition en brouillon avec des lignes neuves ex-1, ex-2…', () => {
    const draft = proposalToSessionDraft(validProposal({ name: '  Jambes  ' }));
    expect(draft).toEqual({
      name: 'Jambes',
      exercises: [
        { id: 'ex-1', exerciseId: 'squat', sets: 4, reps: '8-12', rest: 90 },
        { id: 'ex-2', exerciseId: 'fentes', sets: 3, reps: '10-12 par jambe', rest: 60 },
      ],
    });
  });
});

describe('brouillon créateur transitoire', () => {
  it('stocke, relit une copie puis efface le brouillon', () => {
    const draft = proposalToSessionDraft(validProposal());
    const id = storeCoachCreatorDraft(draft);
    const read = readCoachCreatorDraft(id);
    expect(read).toEqual(draft);
    if (read) read.name = 'modifié';
    expect(readCoachCreatorDraft(id)?.name).toBe('Jambes maison');
    clearCoachCreatorDraft(id);
    expect(readCoachCreatorDraft(id)).toBeNull();
    expect(readCoachCreatorDraft(null)).toBeNull();
    clearCoachCreatorDraft('inconnu');
  });
});

describe('création d’une séance depuis un brouillon (domaine P5.3)', () => {
  const baseProgram: CustomProgram = {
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
  };

  it('crée une séance validée sans modifier le tableau d’origine', () => {
    const programs = [baseProgram];
    const result = createSession(programs, 'prog-1', proposalToSessionDraft(validProposal()), 2000);
    expect(result.ok).toBe(true);
    expect(programs[0]?.sessions).toHaveLength(1);
    if (result.ok) {
      expect(result.programs[0]?.sessions).toHaveLength(2);
      expect(result.programs[0]?.sessions[1]).toEqual({
        id: 'session-2',
        name: 'Jambes maison',
        exercises: [
          { id: 'ex-1', exerciseId: 'squat', sets: 4, reps: '8-12', rest: 90 },
          { id: 'ex-2', exerciseId: 'fentes', sets: 3, reps: '10-12 par jambe', rest: 60 },
        ],
      });
    }
  });

  it('refuse nom dupliqué, exercice inconnu, doublon et programme prédéfini', () => {
    const duplicateName = createSession(
      [baseProgram],
      'prog-1',
      { ...proposalToSessionDraft(validProposal()), name: 'séance a' },
      2000
    );
    expect(duplicateName).toEqual({ ok: false, error: PROGRAM_ERRORS.sessionNameDuplicate });

    const unknown = createSession(
      [baseProgram],
      'prog-1',
      {
        name: 'Autre',
        exercises: [{ id: 'ex-1', exerciseId: 'inconnu', sets: 3, reps: '10', rest: 60 }],
      },
      2000
    );
    expect(unknown).toEqual({ ok: false, error: PROGRAM_ERRORS.exerciseCatalogNotFound });

    const duplicateExercise = createSession(
      [baseProgram],
      'prog-1',
      {
        name: 'Autre',
        exercises: [
          { id: 'ex-1', exerciseId: 'squat', sets: 3, reps: '10', rest: 60 },
          { id: 'ex-2', exerciseId: 'squat', sets: 3, reps: '10', rest: 60 },
        ],
      },
      2000
    );
    expect(duplicateExercise).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.exerciseAlreadyInSession,
    });

    const preset = createSession(
      [baseProgram],
      'full-body-maison',
      proposalToSessionDraft(validProposal()),
      2000
    );
    expect(preset).toEqual({ ok: false, error: PROGRAM_ERRORS.presetReadOnly });
    expect(defaultAppState().programs).toEqual([]);
  });
});
