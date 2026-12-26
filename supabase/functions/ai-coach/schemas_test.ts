import { assertEquals, assert } from '@std/assert';

import {
  coachRequestSchema,
  parseModelOutput,
  validateSessionProposal,
  type SessionProposal,
} from './schemas.ts';

function validProposal(overrides: Partial<SessionProposal> = {}): SessionProposal {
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

Deno.test('validateSessionProposal : accepte une proposition valide du catalogue (Array ou Set)', () => {
  const fromArray = validateSessionProposal(validProposal(), ['squat', 'fentes']);
  assert(fromArray.ok);
  assertEquals(fromArray.proposal.name, 'Jambes maison');

  const fromSet = validateSessionProposal(validProposal(), new Set(['squat', 'fentes']));
  assert(fromSet.ok);
  assertEquals(fromSet.proposal.exercises.length, 2);

  const numericReps = validateSessionProposal(
    {
      ...validProposal(),
      exercises: [{ exerciseId: 'squat', sets: 4, reps: 10, rest: 90 }],
    },
    ['squat']
  );
  assert(numericReps.ok);
  assertEquals(numericReps.proposal.exercises[0]?.reps, '10');
});

Deno.test('validateSessionProposal : bornes, doublons, catalogue et schéma strict', () => {
  assertEquals(validateSessionProposal(validProposal(), ['squat']), {
    ok: false,
    reason: 'unknown_exercise',
  });
  assertEquals(validateSessionProposal(validProposal(), []), {
    ok: false,
    reason: 'unknown_exercise',
  });

  const duplicate = validateSessionProposal(
    {
      ...validProposal(),
      exercises: [
        { exerciseId: 'squat', sets: 3, reps: '10', rest: 60 },
        { exerciseId: 'squat', sets: 4, reps: '8', rest: 90 },
      ],
    },
    ['squat']
  );
  assertEquals(duplicate, { ok: false, reason: 'invalid' });

  const invalidCases: unknown[] = [
    { ...validProposal(), type: 'autre' },
    { ...validProposal(), name: '   ' },
    { ...validProposal(), extra: true },
    { ...validProposal(), exercises: [] },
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
    { ...validProposal(), exercises: [{ exerciseId: 'squat', sets: 1.5, reps: '10', rest: 60 }] },
  ];
  for (const candidate of invalidCases) {
    assertEquals(validateSessionProposal(candidate, ['squat', 'ex-0']), {
      ok: false,
      reason: 'invalid',
    });
  }

  const maxBounds = validateSessionProposal(
    {
      ...validProposal(),
      exercises: Array.from({ length: 15 }, (_, index) => ({
        exerciseId: `ex-${index}`,
        sets: 10,
        reps: '30',
        rest: 300,
      })),
    },
    Array.from({ length: 15 }, (_, index) => `ex-${index}`)
  );
  assert(maxBounds.ok);
});

Deno.test('parseModelOutput : JSON, fences Markdown, texte simple et JSON invalide', () => {
  const valid = parseModelOutput(
    JSON.stringify({ message: 'Réponse', sessionProposal: validProposal() }),
    ['squat', 'fentes']
  );
  assert(valid !== null);
  assertEquals(valid.message, 'Réponse');
  assertEquals(valid.proposal?.name, 'Jambes maison');
  assertEquals(valid.proposalInvalid, false);

  const fenced = parseModelOutput(
    '```json\n' + JSON.stringify({ message: 'Avec fences', sessionProposal: null }) + '\n```',
    []
  );
  assert(fenced !== null);
  assertEquals(fenced.message, 'Avec fences');
  assertEquals(fenced.proposal, null);

  const plain = parseModelOutput('Texte simple sans JSON.', []);
  assert(plain !== null);
  assertEquals(plain.message, 'Texte simple sans JSON.');
  assertEquals(plain.proposal, null);
  assertEquals(plain.proposalInvalid, false);

  assertEquals(parseModelOutput('', []), null);
  assertEquals(parseModelOutput('   ', []), null);
  assertEquals(parseModelOutput('{json invalide', []), null);
  assertEquals(parseModelOutput('[1, 2, 3]', []), null);
  assertEquals(parseModelOutput(JSON.stringify({ sessionProposal: null }), []), null);
  assertEquals(parseModelOutput(JSON.stringify({ message: '   ' }), []), null);
});

Deno.test('parseModelOutput : proposition invalide ou hors catalogue ignorée mais message conservé', () => {
  const unknown = parseModelOutput(
    JSON.stringify({
      message: 'Voici une séance.',
      sessionProposal: {
        ...validProposal(),
        exercises: [{ exerciseId: 'invente', sets: 3, reps: '10', rest: 60 }],
      },
    }),
    ['squat']
  );
  assert(unknown !== null);
  assertEquals(unknown.message, 'Voici une séance.');
  assertEquals(unknown.proposal, null);
  assertEquals(unknown.proposalInvalid, true);

  const duplicate = parseModelOutput(
    JSON.stringify({
      message: 'Doublon.',
      sessionProposal: {
        ...validProposal(),
        exercises: [
          { exerciseId: 'squat', sets: 3, reps: '10', rest: 60 },
          { exerciseId: 'squat', sets: 4, reps: '8', rest: 90 },
        ],
      },
    }),
    ['squat']
  );
  assert(duplicate !== null);
  assertEquals(duplicate.proposal, null);
  assertEquals(duplicate.proposalInvalid, true);

  const aliasProposal = parseModelOutput(
    JSON.stringify({ message: 'Alias.', proposal: validProposal() }),
    ['squat', 'fentes']
  );
  assert(aliasProposal !== null);
  assertEquals(aliasProposal.proposal?.name, 'Jambes maison');
});

Deno.test('coachRequestSchema : borne le message, le contexte et refuse les clés inconnues', () => {
  const valid = coachRequestSchema.safeParse({
    conversationId: null,
    message: '  Bonjour  ',
    context: {
      activeProgramName: 'Full body maison',
      programsSummary: 'Actif : Full body maison',
      historySummary: 'Total séances : 0',
      catalog: [{ id: 'squat', name: 'Squat', muscles: 'Quadriceps' }],
    },
  });
  assert(valid.success);
  assertEquals(valid.data.message, 'Bonjour');

  assertEquals(
    coachRequestSchema.safeParse({ message: 'a'.repeat(2001) }).success,
    false
  );
  assertEquals(
    coachRequestSchema.safeParse({ message: 'ok', extra: true }).success,
    false
  );
  assertEquals(
    coachRequestSchema.safeParse({
      message: 'ok',
      context: {
        catalog: Array.from({ length: 61 }, (_, index) => ({
          id: `ex-${index}`,
          name: 'Nom',
        })),
      },
    }).success,
    false
  );
});
