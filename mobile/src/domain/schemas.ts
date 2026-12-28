import { z } from 'zod';

import { MAX_HISTORY, MAX_HOLD_MS, timedTargetSec } from './helpers';
import { LEGACY_PROGRAM } from './legacyProgram';
import { isPresetSessionFor } from './presets';
import { PROGRAM } from './program';
import { defaultReminderSettings, isValidTimeZone, REMINDER_TIME_PATTERN } from './reminders';
import {
  ALL_SESSION_ID_VALUES,
  EQUIPMENT_TYPES,
  EXERCISE_LEVELS,
  LEGACY_SCHEMA_VERSION_V2,
  LEGACY_SESSION_ID_VALUES,
  MAX_EXERCISE_REPS_LENGTH,
  MAX_EXERCISE_REST_SEC,
  MAX_EXERCISE_SETS,
  MAX_EXERCISES_PER_SESSION,
  MAX_PROGRAM_NAME_LENGTH,
  MAX_SESSION_NAME_LENGTH,
  MAX_SESSIONS_PER_PROGRAM,
  MAX_USER_PROGRAMS,
  MUSCLE_GROUPS,
  PRESET_PROGRAM_ID,
  SCHEMA_VERSION,
  isPresetProgramId,
} from './types';
import type {
  ActiveWorkout,
  AppState,
  CustomProgram,
  CustomProgramExercise,
  CustomProgramSession,
  Exercise,
  HoldState,
  Program,
  ProgramSession,
  ReminderSettings,
  RestState,
  Settings,
  WorkoutLog,
} from './types';

export const legacySessionIdSchema = z.enum(LEGACY_SESSION_ID_VALUES);

export const sessionIdSchema = z.enum(ALL_SESSION_ID_VALUES);

export const themePreferenceSchema = z.enum(['auto', 'light', 'dark']);

export const muscleGroupSchema = z.enum(MUSCLE_GROUPS);

export const equipmentSchema = z.enum(EQUIPMENT_TYPES);

export const exerciseLevelSchema = z.enum(EXERCISE_LEVELS);

export const exerciseSchema: z.ZodType<Exercise> = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  muscles: z.string().min(1),
  muscleGroups: z.array(muscleGroupSchema).default([]),
  equipment: equipmentSchema.default('bodyweight'),
  level: exerciseLevelSchema.default('debutant'),
  sets: z.number().int().min(1).max(MAX_EXERCISE_SETS),
  reps: z.string().min(1),
  rest: z.number().int().min(0).max(MAX_EXERCISE_REST_SEC),
  tip: z.string().min(1),
  img: z.string().min(1).optional(),
  imgPeak: z.string().min(1).optional(),
  alt: z.string().min(1),
});

export const programSessionSchema: z.ZodType<ProgramSession> = z.object({
  id: legacySessionIdSchema,
  title: z.string().min(1),
  subtitle: z.string().min(1).optional(),
  estimate: z.number().int().nonnegative(),
  exercises: z.array(exerciseSchema),
});

export const programSchema: z.ZodType<Program> = z.object({
  A: programSessionSchema,
  B: programSessionSchema,
  C: programSessionSchema,
  D: programSessionSchema,
});

const programItemIdSchema = z.string().min(1).max(64);

export const customProgramExerciseSchema: z.ZodType<CustomProgramExercise> = z.object({
  id: programItemIdSchema,
  exerciseId: programItemIdSchema,
  sets: z.number().int().min(1).max(MAX_EXERCISE_SETS),
  reps: z.string().trim().min(1).max(MAX_EXERCISE_REPS_LENGTH),
  rest: z.number().int().min(0).max(MAX_EXERCISE_REST_SEC),
});

export const customProgramSessionSchema: z.ZodType<CustomProgramSession> = z
  .object({
    id: programItemIdSchema,
    name: z.string().trim().min(1).max(MAX_SESSION_NAME_LENGTH),
    exercises: z.array(customProgramExerciseSchema).max(MAX_EXERCISES_PER_SESSION),
  })
  .superRefine((session, ctx) => {
    const ids = new Set<string>();
    session.exercises.forEach((exercise, index) => {
      if (ids.has(exercise.id)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Identifiant de ligne dupliqué dans la séance',
          path: ['exercises', index, 'id'],
        });
      }
      ids.add(exercise.id);
    });
  });

export const customProgramSchema: z.ZodType<CustomProgram> = z
  .object({
    id: programItemIdSchema.refine((id) => !isPresetProgramId(id), {
      message: 'Identifiant réservé à un programme prédéfini',
    }),
    name: z.string().trim().min(1).max(MAX_PROGRAM_NAME_LENGTH),
    sessions: z.array(customProgramSessionSchema).min(1).max(MAX_SESSIONS_PER_PROGRAM),
    createdAt: z.number().nonnegative(),
    updatedAt: z.number().nonnegative(),
  })
  .superRefine((program, ctx) => {
    const sessionIds = new Set<string>();
    program.sessions.forEach((session, index) => {
      if (sessionIds.has(session.id)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Identifiant de séance dupliqué dans le programme',
          path: ['sessions', index, 'id'],
        });
      }
      sessionIds.add(session.id);
    });
  });

export const restStateSchema: z.ZodType<RestState> = z.object({
  endsAt: z.number(),
  totalMs: z.number().min(1000),
  origin: z.number().int().nonnegative(),
  advanceTo: z.number().int().nonnegative(),
});

export const holdStateSchema: z.ZodType<HoldState> = z
  .object({
    elapsedMs: z.number().nonnegative().max(MAX_HOLD_MS),
    running: z.boolean(),
    startedAt: z.number().nonnegative(),
  })
  .refine((hold) => !hold.running || hold.startedAt > 0, {
    message: 'Un chrono en cours doit avoir un startedAt positif',
    path: ['startedAt'],
  });

export const activeWorkoutSchema: z.ZodType<ActiveWorkout> = z
  .object({
    programId: programItemIdSchema,
    programName: z.string().trim().min(1).max(MAX_PROGRAM_NAME_LENGTH),
    session: programItemIdSchema,
    sessionName: z.string().trim().min(1).max(MAX_SESSION_NAME_LENGTH),
    exercises: z.array(exerciseSchema).min(1).max(MAX_EXERCISES_PER_SESSION),
    startedAt: z.number().nonnegative(),
    currentIndex: z.number().int().nonnegative(),
    done: z.array(z.array(z.boolean())),
    skipped: z.array(z.boolean()),
    rest: restStateSchema.nullable(),
    hold: holdStateSchema.nullable(),
  })
  .superRefine((active, ctx) => {
    if (
      isPresetProgramId(active.programId) &&
      !isPresetSessionFor(active.programId, active.session)
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'Séance prédéfinie inconnue',
        path: ['session'],
      });
    }
    const count = active.exercises.length;
    if (active.currentIndex >= count) {
      ctx.addIssue({ code: 'custom', message: 'currentIndex hors séance', path: ['currentIndex'] });
    }
    if (active.done.length !== count) {
      ctx.addIssue({
        code: 'custom',
        message: 'Nombre de séries par exercice incohérent',
        path: ['done'],
      });
    }
    active.exercises.forEach((exercise, index) => {
      const sets = active.done[index];
      if (!sets || sets.length !== exercise.sets) {
        ctx.addIssue({
          code: 'custom',
          message: `Séries attendues : ${exercise.sets}`,
          path: ['done', index],
        });
      }
    });
    if (active.skipped.length !== count) {
      ctx.addIssue({
        code: 'custom',
        message: 'Nombre d’exercices passés incohérent',
        path: ['skipped'],
      });
    }
    if (active.rest) {
      if (active.rest.origin >= count) {
        ctx.addIssue({
          code: 'custom',
          message: 'Origine du repos hors séance',
          path: ['rest', 'origin'],
        });
      }
      if (active.rest.advanceTo >= count) {
        ctx.addIssue({
          code: 'custom',
          message: 'Exercice suivant hors séance',
          path: ['rest', 'advanceTo'],
        });
      }
    }
    const current = active.exercises[active.currentIndex];
    if (active.hold && (!current || timedTargetSec(current) === 0)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Chrono de tenue sur un exercice non chronométré',
        path: ['hold'],
      });
    }
  });

export const workoutLogSchema: z.ZodType<WorkoutLog> = z
  .object({
    id: z.string().min(1),
    programId: programItemIdSchema,
    programName: z.string().trim().min(1).max(MAX_PROGRAM_NAME_LENGTH),
    session: programItemIdSchema,
    sessionName: z.string().trim().min(1).max(MAX_SESSION_NAME_LENGTH),
    startedAt: z.number(),
    finishedAt: z.number(),
    durationSec: z.number().nonnegative(),
    setsDone: z.number().int().nonnegative(),
    setsTotal: z.number().int().positive(),
    exercisesDone: z.number().int().nonnegative(),
    exercisesTotal: z.number().int().nonnegative(),
    skipped: z.number().int().nonnegative(),
  })
  .refine((log) => log.setsDone <= log.setsTotal, {
    message: 'setsDone dépasse setsTotal',
    path: ['setsDone'],
  })
  .refine((log) => log.exercisesDone <= log.exercisesTotal, {
    message: 'exercisesDone dépasse exercisesTotal',
    path: ['exercisesDone'],
  })
  .refine((log) => !Number.isNaN(new Date(log.finishedAt).getTime()), {
    message: 'finishedAt invalide',
    path: ['finishedAt'],
  });

export const settingsSchema: z.ZodType<Settings> = z.object({
  theme: themePreferenceSchema,
  sound: z.boolean(),
});

export const reminderSettingsSchema: z.ZodType<ReminderSettings> = z
  .object({
    enabled: z.boolean(),
    days: z.array(z.number().int().min(0).max(6)).max(7),
    time: z.string().regex(REMINDER_TIME_PATTERN),
    timezone: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .refine(isValidTimeZone, { message: 'Fuseau horaire IANA invalide' })
      .nullable(),
    programId: z.string().trim().min(1).max(64).nullable(),
    sessionId: z.string().trim().min(1).max(64).nullable(),
  })
  .superRefine((reminders, ctx) => {
    if (new Set(reminders.days).size !== reminders.days.length) {
      ctx.addIssue({
        code: 'custom',
        message: 'Jours de rappel dupliqués',
        path: ['days'],
      });
    }
    for (let index = 1; index < reminders.days.length; index += 1) {
      if (reminders.days[index] <= reminders.days[index - 1]) {
        ctx.addIssue({
          code: 'custom',
          message: 'Jours de rappel non triés',
          path: ['days'],
        });
        break;
      }
    }
    if (reminders.enabled && reminders.days.length === 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'Au moins un jour est requis pour activer les rappels',
        path: ['days'],
      });
    }
    if (reminders.programId === null && reminders.sessionId !== null) {
      ctx.addIssue({
        code: 'custom',
        message: 'Une séance de rappel exige un programme',
        path: ['sessionId'],
      });
    }
  });

export const appStateSchema: z.ZodType<AppState> = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    selectedSession: sessionIdSchema,
    active: activeWorkoutSchema.nullable(),
    history: z.array(workoutLogSchema).max(MAX_HISTORY),
    settings: settingsSchema,
    programs: z.array(customProgramSchema).max(MAX_USER_PROGRAMS).default([]),
    selectedProgramId: programItemIdSchema.default(PRESET_PROGRAM_ID),
    selectedProgramSessionId: programItemIdSchema.nullable().default(null),
    reminders: reminderSettingsSchema.default(defaultReminderSettings()),
  })
  .superRefine((state, ctx) => {
    const programIds = new Set<string>();
    state.programs.forEach((program, index) => {
      if (programIds.has(program.id)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Identifiant de programme dupliqué',
          path: ['programs', index, 'id'],
        });
      }
      programIds.add(program.id);
    });

    if (isPresetProgramId(state.selectedProgramId)) {
      if (state.selectedProgramSessionId !== null) {
        ctx.addIssue({
          code: 'custom',
          message: 'Le programme prédéfini n’a pas de séance personnalisée sélectionnée',
          path: ['selectedProgramSessionId'],
        });
      }
      if (!isPresetSessionFor(state.selectedProgramId, state.selectedSession)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Séance sélectionnée inconnue pour ce programme prédéfini',
          path: ['selectedSession'],
        });
      }
    } else {
      const selectedProgram = state.programs.find(
        (program) => program.id === state.selectedProgramId
      );
      if (!selectedProgram) {
        ctx.addIssue({
          code: 'custom',
          message: 'Programme sélectionné introuvable',
          path: ['selectedProgramId'],
        });
      } else if (
        state.selectedProgramSessionId === null ||
        !selectedProgram.sessions.some((session) => session.id === state.selectedProgramSessionId)
      ) {
        ctx.addIssue({
          code: 'custom',
          message: 'Séance sélectionnée introuvable dans le programme',
          path: ['selectedProgramSessionId'],
        });
      }
    }

    if (state.reminders.programId !== null) {
      if (isPresetProgramId(state.reminders.programId)) {
        if (
          state.reminders.sessionId !== null &&
          !isPresetSessionFor(state.reminders.programId, state.reminders.sessionId)
        ) {
          ctx.addIssue({
            code: 'custom',
            message: 'Séance de rappel prédéfinie inconnue',
            path: ['reminders', 'sessionId'],
          });
        }
      } else {
        const reminderProgram = state.programs.find(
          (program) => program.id === state.reminders.programId
        );
        if (!reminderProgram) {
          ctx.addIssue({
            code: 'custom',
            message: 'Programme de rappel introuvable',
            path: ['reminders', 'programId'],
          });
        } else if (
          state.reminders.sessionId !== null &&
          !reminderProgram.sessions.some((session) => session.id === state.reminders.sessionId)
        ) {
          ctx.addIssue({
            code: 'custom',
            message: 'Séance de rappel introuvable dans le programme',
            path: ['reminders', 'sessionId'],
          });
        }
      }
    }

    if (!state.active) return;
    if (isPresetProgramId(state.active.programId)) {
      if (
        state.selectedProgramId !== state.active.programId ||
        state.selectedProgramSessionId !== null
      ) {
        ctx.addIssue({
          code: 'custom',
          message: 'Une séance active prédéfinie impose la sélection de son programme prédéfini',
          path: ['selectedProgramId'],
        });
      }
      if (state.selectedSession !== state.active.session) {
        ctx.addIssue({
          code: 'custom',
          message: 'La séance active doit être sélectionnée',
          path: ['selectedSession'],
        });
      }
      return;
    }
    if (
      state.selectedProgramId !== state.active.programId ||
      state.selectedProgramSessionId !== state.active.session
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'La séance active doit correspondre à la séance sélectionnée',
        path: ['selectedProgramId'],
      });
    }
  });

export const legacyStateV1Schema = z
  .object({
    v: z.unknown().optional(),
    selectedSession: z.unknown().optional(),
    active: z.unknown().optional(),
    history: z.unknown().optional(),
    theme: z.unknown().optional(),
    soundOn: z.unknown().optional(),
  })
  .passthrough();

/** Séance active au format v2/legacy (A/B uniquement, sans snapshot d'exercices). */
export const legacyActiveWorkoutSchemaV2 = z
  .object({
    session: legacySessionIdSchema,
    startedAt: z.number().nonnegative(),
    currentIndex: z.number().int().nonnegative(),
    done: z.array(z.array(z.boolean())),
    skipped: z.array(z.boolean()),
    rest: restStateSchema.nullable(),
    hold: holdStateSchema.nullable(),
  })
  .superRefine((active, ctx) => {
    const currentSession = PROGRAM[active.session];
    const legacySession =
      active.session === 'A' || active.session === 'B' ? LEGACY_PROGRAM[active.session] : null;
    const matches = (candidate: ProgramSession): boolean =>
      active.currentIndex < candidate.exercises.length &&
      active.done.length === candidate.exercises.length &&
      active.done.every((sets, index) => sets.length === candidate.exercises[index]?.sets) &&
      active.skipped.length === candidate.exercises.length;
    const session =
      matches(currentSession) || !legacySession || !matches(legacySession)
        ? currentSession
        : legacySession;
    const count = session.exercises.length;
    if (active.currentIndex >= count) {
      ctx.addIssue({ code: 'custom', message: 'currentIndex hors séance', path: ['currentIndex'] });
    }
    if (active.done.length !== count) {
      ctx.addIssue({
        code: 'custom',
        message: 'Nombre de séries par exercice incohérent',
        path: ['done'],
      });
    }
    session.exercises.forEach((exercise, index) => {
      const sets = active.done[index];
      if (!sets || sets.length !== exercise.sets) {
        ctx.addIssue({
          code: 'custom',
          message: `Séries attendues : ${exercise.sets}`,
          path: ['done', index],
        });
      }
    });
    if (active.skipped.length !== count) {
      ctx.addIssue({
        code: 'custom',
        message: 'Nombre d’exercices passés incohérent',
        path: ['skipped'],
      });
    }
    if (active.rest) {
      if (active.rest.origin >= count) {
        ctx.addIssue({
          code: 'custom',
          message: 'Origine du repos hors séance',
          path: ['rest', 'origin'],
        });
      }
      if (active.rest.advanceTo >= count) {
        ctx.addIssue({
          code: 'custom',
          message: 'Exercice suivant hors séance',
          path: ['rest', 'advanceTo'],
        });
      }
    }
    const current = session.exercises[active.currentIndex];
    if (active.hold && (!current || timedTargetSec(current) === 0)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Chrono de tenue sur un exercice non chronométré',
        path: ['hold'],
      });
    }
  });

export const legacyWorkoutLogSchemaV2 = z
  .object({
    id: z.string().min(1),
    session: legacySessionIdSchema,
    startedAt: z.number(),
    finishedAt: z.number(),
    durationSec: z.number().nonnegative(),
    setsDone: z.number().int().nonnegative(),
    setsTotal: z.number().int().positive(),
    exercisesDone: z.number().int().nonnegative(),
    exercisesTotal: z.number().int().nonnegative(),
    skipped: z.number().int().nonnegative(),
  })
  .refine((log) => log.setsDone <= log.setsTotal, {
    message: 'setsDone dépasse setsTotal',
    path: ['setsDone'],
  })
  .refine((log) => log.exercisesDone <= log.exercisesTotal, {
    message: 'exercisesDone dépasse exercisesTotal',
    path: ['exercisesDone'],
  })
  .refine((log) => !Number.isNaN(new Date(log.finishedAt).getTime()), {
    message: 'finishedAt invalide',
    path: ['finishedAt'],
  });

/** État v2 complet (programmes locaux inclus) accepté à l'import et migré vers v3. */
export const legacyAppStateV2Schema = z
  .object({
    schemaVersion: z.literal(LEGACY_SCHEMA_VERSION_V2),
    selectedSession: legacySessionIdSchema,
    active: legacyActiveWorkoutSchemaV2.nullable(),
    history: z.array(legacyWorkoutLogSchemaV2).max(MAX_HISTORY),
    settings: settingsSchema,
    programs: z.array(customProgramSchema).max(MAX_USER_PROGRAMS).default([]),
    selectedProgramId: programItemIdSchema.default(PRESET_PROGRAM_ID),
    selectedProgramSessionId: programItemIdSchema.nullable().default(null),
  })
  .superRefine((state, ctx) => {
    const programIds = new Set<string>();
    state.programs.forEach((program, index) => {
      if (programIds.has(program.id)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Identifiant de programme dupliqué',
          path: ['programs', index, 'id'],
        });
      }
      programIds.add(program.id);
    });
    if (state.active && state.selectedSession !== state.active.session) {
      ctx.addIssue({
        code: 'custom',
        message: 'La séance active doit être sélectionnée',
        path: ['selectedSession'],
      });
    }
    if (state.active) {
      if (
        state.selectedProgramId !== PRESET_PROGRAM_ID ||
        state.selectedProgramSessionId !== null
      ) {
        ctx.addIssue({
          code: 'custom',
          message: 'Une séance active impose le programme prédéfini',
          path: ['selectedProgramId'],
        });
      }
      return;
    }
    if (state.selectedProgramId === PRESET_PROGRAM_ID) {
      if (state.selectedProgramSessionId !== null) {
        ctx.addIssue({
          code: 'custom',
          message: 'Le programme prédéfini n’a pas de séance personnalisée sélectionnée',
          path: ['selectedProgramSessionId'],
        });
      }
      return;
    }
    const selectedProgram = state.programs.find(
      (program) => program.id === state.selectedProgramId
    );
    if (!selectedProgram) {
      ctx.addIssue({
        code: 'custom',
        message: 'Programme sélectionné introuvable',
        path: ['selectedProgramId'],
      });
      return;
    }
    if (
      state.selectedProgramSessionId === null ||
      !selectedProgram.sessions.some((session) => session.id === state.selectedProgramSessionId)
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'Séance sélectionnée introuvable dans le programme',
        path: ['selectedProgramSessionId'],
      });
    }
  });
