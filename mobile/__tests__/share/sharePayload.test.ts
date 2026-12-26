import { CATALOG, findCatalogExercise } from '@/domain';
import {
  SHARE_MAX_PAYLOAD_BYTES,
  SHARE_PAYLOAD_ERRORS,
  SHARE_PAYLOAD_VERSION,
  SHARE_SERVER_MAX_PAYLOAD_BYTES,
  buildShareMessage,
  buildSharePayload,
  buildSharePreviewDetails,
  formatShareCode,
  normalizeShareToken,
  parseSharePayload,
  utf8ByteLength,
  type SharePayload,
} from '@/share';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

const VALID_TOKEN = '0123456789abcdef0123456789abcdef';

const baseProgram = {
  id: 'prog-local-1',
  name: '  Mon programme  ',
  sessions: [
    {
      name: ' Séance A ',
      exercises: [
        { exerciseId: 'squat', sets: 4, reps: ' 8 ', rest: 120 },
        { exerciseId: 'exercice-supprime', sets: 3, reps: '10', rest: 60 },
        { exerciseId: 'squat', sets: 5, reps: '6', rest: 90 },
        { exerciseId: 'pompes', sets: 3, reps: '10-12', rest: 60 },
      ],
    },
    {
      name: 'Séance B',
      exercises: [{ exerciseId: 'tractions-pronation', sets: 3, reps: '8', rest: 90 }],
    },
  ],
};

describe('payload instantané de partage (P4.1b)', () => {
  it('construit un instantané figé sans identifiants locaux ni données personnelles', () => {
    const result = buildSharePayload(baseProgram);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.payload).toEqual({
      version: SHARE_PAYLOAD_VERSION,
      programName: 'Mon programme',
      sessions: [
        {
          name: 'Séance A',
          exercises: [
            { exerciseId: 'squat', sets: 4, reps: '8', rest: 120 },
            { exerciseId: 'pompes', sets: 3, reps: '10-12', rest: 60 },
          ],
        },
        {
          name: 'Séance B',
          exercises: [{ exerciseId: 'tractions-pronation', sets: 3, reps: '8', rest: 90 }],
        },
      ],
    });
    const serialized = JSON.stringify(result.payload);
    expect(serialized).not.toContain('prog-local-1');
    expect(serialized).not.toContain('session-1');
    expect(serialized).not.toContain('createdAt');
    expect(serialized).not.toContain('@');
    expect(serialized).not.toContain('owner');
  });

  it('ignore les exercices retirés du catalogue et refuse un programme sans exercice valide', () => {
    const removedOnly = buildSharePayload({
      name: 'Ancien programme',
      sessions: [
        {
          name: 'Séance A',
          exercises: [{ exerciseId: 'exercice-retire', sets: 3, reps: '10', rest: 60 }],
        },
      ],
    });
    expect(removedOnly).toEqual({ ok: false, error: SHARE_PAYLOAD_ERRORS.empty });
  });

  it('tous les identifiants du payload appartiennent au catalogue local', () => {
    const result = buildSharePayload(baseProgram);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    for (const session of result.payload.sessions) {
      for (const exercise of session.exercises) {
        expect(findCatalogExercise(exercise.exerciseId)).toBeDefined();
      }
    }
    expect(CATALOG.length).toBeGreaterThanOrEqual(32);
  });

  it('valide un payload correct et rejette les bornes hors limites', () => {
    const valid: SharePayload = {
      version: 1,
      programName: 'Programme',
      sessions: [
        {
          name: 'Séance A',
          exercises: [{ exerciseId: 'squat', sets: 10, reps: '1-30', rest: 300 }],
        },
      ],
    };
    expect(parseSharePayload(valid)).toMatchObject({ ok: true });

    const cases: unknown[] = [
      { ...valid, version: 2 },
      { ...valid, programName: '   ' },
      { ...valid, programName: 'x'.repeat(61) },
      { ...valid, sessions: [] },
      {
        ...valid,
        sessions: Array.from({ length: 11 }, (_, index) => ({ name: `S${index}`, exercises: [] })),
      },
      {
        ...valid,
        sessions: [
          {
            name: 'Séance A',
            exercises: Array.from({ length: 16 }, (_, index) => ({
              exerciseId: CATALOG[index]?.id ?? 'squat',
              sets: 3,
              reps: '10',
              rest: 60,
            })),
          },
        ],
      },
      {
        ...valid,
        sessions: [
          {
            name: 'Séance A',
            exercises: [{ exerciseId: 'squat', sets: 0, reps: '10', rest: 60 }],
          },
        ],
      },
      {
        ...valid,
        sessions: [
          {
            name: 'Séance A',
            exercises: [{ exerciseId: 'squat', sets: 11, reps: '10', rest: 60 }],
          },
        ],
      },
      {
        ...valid,
        sessions: [
          {
            name: 'Séance A',
            exercises: [{ exerciseId: 'squat', sets: 3, reps: '10', rest: 301 }],
          },
        ],
      },
      {
        ...valid,
        sessions: [
          {
            name: 'Séance A',
            exercises: [{ exerciseId: 'squat', sets: 3, reps: 'x'.repeat(31), rest: 60 }],
          },
        ],
      },
      {
        ...valid,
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
        ...valid,
        sessions: [
          { name: 'Séance A', exercises: [] },
          { name: ' séance a ', exercises: [] },
        ],
      },
    ];
    for (const candidate of cases) {
      expect(parseSharePayload(candidate)).toEqual({
        ok: false,
        error: SHARE_PAYLOAD_ERRORS.invalid,
      });
    }
  });

  it('accepte un exercice absent du catalogue local à la résolution (fallback import)', () => {
    const retired = {
      version: 1,
      programName: 'Programme récent',
      sessions: [
        {
          name: 'Séance A',
          exercises: [
            { exerciseId: 'exercice-retire', sets: 3, reps: '10', rest: 60 },
            { exerciseId: 'squat', sets: 4, reps: '8', rest: 120 },
          ],
        },
      ],
    };
    const parsed = parseSharePayload(retired);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.payload.sessions[0]?.exercises[0]?.exerciseId).toBe('exercice-retire');
    const details = buildSharePreviewDetails(parsed.payload);
    expect(details.retiredExerciseCount).toBe(1);
    expect(details.sessions[0]?.exercises[0]).toMatchObject({
      name: 'Exercice retiré du catalogue',
      inCatalog: false,
    });
    expect(details.sessions[0]?.exercises[1]?.inCatalog).toBe(true);
  });

  it('rejette un payload trop volumineux (> 32 Ko)', () => {
    const valid: SharePayload = {
      version: 1,
      programName: 'Programme',
      sessions: [{ name: 'Séance A', exercises: [] }],
    };
    const oversized = { ...valid, extra: 'x'.repeat(SHARE_MAX_PAYLOAD_BYTES + 1) };
    expect(parseSharePayload(oversized)).toEqual({
      ok: false,
      error: SHARE_PAYLOAD_ERRORS.tooLarge,
    });
    expect(SHARE_MAX_PAYLOAD_BYTES).toBe(30 * 1024);
    expect(SHARE_SERVER_MAX_PAYLOAD_BYTES).toBe(32 * 1024);
    expect(utf8ByteLength('é')).toBe(2);
    expect(utf8ByteLength('😀')).toBe(4);
    expect(utf8ByteLength('abc')).toBe(3);
    expect(parseSharePayload(null)).toEqual({
      ok: false,
      error: SHARE_PAYLOAD_ERRORS.invalid,
    });
  });

  it('normalise les codes lisibles (groupes de 4, casse et tirets tolérés)', () => {
    const code = formatShareCode(VALID_TOKEN);
    expect(code).toBe('0123-4567-89AB-CDEF-0123-4567-89AB-CDEF');
    expect(normalizeShareToken(code)).toBe(VALID_TOKEN);
    expect(normalizeShareToken(`  ${code.toLowerCase()}  `)).toBe(VALID_TOKEN);
    expect(normalizeShareToken('0123456789abcdef0123456789abcdef')).toBe(VALID_TOKEN);
    expect(normalizeShareToken('trop-court')).toBeNull();
    expect(normalizeShareToken('z'.repeat(32))).toBeNull();
    expect(normalizeShareToken(null)).toBeNull();
  });

  it('résout les noms du catalogue et les compteurs pour l’aperçu', () => {
    const details = buildSharePreviewDetails({
      version: 1,
      programName: 'Programme',
      sessions: [
        {
          name: 'Séance A',
          exercises: [
            { exerciseId: 'squat', sets: 4, reps: '8', rest: 120 },
            { exerciseId: 'pompes', sets: 3, reps: '10', rest: 60 },
          ],
        },
        {
          name: 'Séance B',
          exercises: [{ exerciseId: 'tractions-pronation', sets: 3, reps: '8', rest: 90 }],
        },
      ],
    });
    expect(details.sessionCount).toBe(2);
    expect(details.exerciseCount).toBe(3);
    expect(details.setCount).toBe(10);
    expect(details.sessions[0]?.exercises[0]?.name).toBe(findCatalogExercise('squat')?.name);
    expect(details.sessions[0]?.exercises[0]?.inCatalog).toBe(true);
  });

  it('construit un message de partage lisible avec le lien et le code', () => {
    const message = buildShareMessage({
      programName: 'Mon programme',
      link: 'https://soma.example.fr/share.html?t=abc',
      code: 'ABCD-EFGH',
    });
    expect(message).toContain('Mon programme');
    expect(message).toContain('https://soma.example.fr/share.html?t=abc');
    expect(message).toContain('Code de partage : ABCD-EFGH');
  });
});
