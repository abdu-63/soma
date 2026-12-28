/** Séances du programme prédéfini « Push / Pull maison » (historique A/B/C/D). */
export const LEGACY_SESSION_ID_VALUES = ['A', 'B', 'C', 'D'] as const;

/** Séances du programme prédéfini « PPL salle » (identifiants globalement uniques). */
export const PPL_SESSION_ID_VALUES = [
  'push-a',
  'pull-a',
  'legs-a',
  'push-b',
  'pull-b',
  'legs-b',
] as const;

export type LegacySessionId = (typeof LEGACY_SESSION_ID_VALUES)[number];
export type PplSessionId = (typeof PPL_SESSION_ID_VALUES)[number];
export type SessionId = LegacySessionId | PplSessionId;

export const ALL_SESSION_ID_VALUES = [
  ...LEGACY_SESSION_ID_VALUES,
  ...PPL_SESSION_ID_VALUES,
] as const;

export type ThemePreference = 'auto' | 'light' | 'dark';

export const MUSCLE_GROUPS = [
  'pectoraux',
  'dos',
  'epaules',
  'biceps',
  'triceps',
  'avant-bras',
  'quadriceps',
  'ischio-jambiers',
  'fessiers',
  'mollets',
  'abdos',
  'lombaires',
  'cardio',
] as const;

export type MuscleGroup = (typeof MUSCLE_GROUPS)[number];

export const EQUIPMENT_TYPES = [
  'bodyweight',
  'dumbbell',
  'chair',
  'table',
  'bench',
  'pull-up-bar',
  'resistance-band',
  'barbell',
  'machine',
  'cable',
] as const;

export type Equipment = (typeof EQUIPMENT_TYPES)[number];

export const EXERCISE_LEVELS = ['debutant', 'intermediaire', 'avance'] as const;

export type Level = (typeof EXERCISE_LEVELS)[number];

export interface Exercise {
  id: string;
  name: string;
  muscles: string;
  muscleGroups: MuscleGroup[];
  equipment: Equipment;
  level: Level;
  sets: number;
  reps: string;
  rest: number;
  tip: string;
  /** Illustration principale (pose de départ, ou image fixe `main`). */
  img?: string;
  /** Seconde pose pour animer un mouvement (`start` → `peak`). */
  imgPeak?: string;
  alt: string;
}

export type ProgramExercise = Exercise;

export interface ProgramSession<E extends Exercise = Exercise> {
  id: SessionId;
  title: string;
  subtitle?: string;
  estimate: number;
  exercises: E[];
}

export type Program<E extends Exercise = Exercise> = Record<LegacySessionId, ProgramSession<E>>;

export interface RestState {
  endsAt: number;
  totalMs: number;
  origin: number;
  advanceTo: number;
}

export interface HoldState {
  elapsedMs: number;
  running: boolean;
  startedAt: number;
}

export interface ActiveWorkout {
  /** `PRESET_PROGRAM_ID` ou identifiant du programme personnalisé joué. */
  programId: string;
  programName: string;
  /** Identifiant de la séance dans son programme (`A`/`B` ou id personnalisé). */
  session: string;
  sessionName: string;
  /** Exercices résolus au démarrage, conservés pour reprendre la séance telle quelle. */
  exercises: Exercise[];
  startedAt: number;
  currentIndex: number;
  done: boolean[][];
  skipped: boolean[];
  rest: RestState | null;
  hold: HoldState | null;
}

export interface WorkoutLog {
  id: string;
  programId: string;
  programName: string;
  session: string;
  sessionName: string;
  startedAt: number;
  finishedAt: number;
  durationSec: number;
  setsDone: number;
  setsTotal: number;
  exercisesDone: number;
  exercisesTotal: number;
  skipped: number;
}

export interface Settings {
  theme: ThemePreference;
  sound: boolean;
}

/**
 * Réglages des rappels hebdomadaires (P3.1).
 * `days` utilise les jours ISO : 0 = lundi … 6 = dimanche.
 * `timezone` null = fuseau de l'appareil (détecté au calcul) ;
 * `programId`/`sessionId` null = séance suivante suggérée.
 */
export interface ReminderSettings {
  enabled: boolean;
  days: number[];
  /** Heure locale au format `HH:MM` (24 h). */
  time: string;
  /** Fuseau IANA (ex. Europe/Paris) ou null pour suivre l'appareil. */
  timezone: string | null;
  programId: string | null;
  sessionId: string | null;
}

export const PRESET_PROGRAM_ID = 'full-body-maison' as const;
export const PRESET_PROGRAM_NAME = 'Push / Pull maison';
export const PPL_PROGRAM_ID = 'ppl-salle' as const;
export const PPL_PROGRAM_NAME = 'PPL salle';
export const PRESET_PROGRAM_IDS = [PRESET_PROGRAM_ID, PPL_PROGRAM_ID] as const;
export type PresetProgramId = (typeof PRESET_PROGRAM_IDS)[number];

export function isPresetProgramId(value: unknown): value is PresetProgramId {
  return value === PRESET_PROGRAM_ID || value === PPL_PROGRAM_ID;
}

/** Bornes des programmes personnalisés (P2.2a). */
export const MAX_PROGRAM_NAME_LENGTH = 60;
export const MAX_SESSION_NAME_LENGTH = 60;
export const MAX_USER_PROGRAMS = 20;
export const MAX_SESSIONS_PER_PROGRAM = 10;
export const MAX_EXERCISES_PER_SESSION = 15;
export const MAX_EXERCISE_SETS = 10;
export const MAX_EXERCISE_REPS_LENGTH = 30;
export const MAX_EXERCISE_REST_SEC = 300;

export type ProgramKind = 'preset' | 'custom';

/** Ligne d'exercice d'une séance personnalisée, référencée par `exerciseId` du catalogue. */
export interface CustomProgramExercise {
  /** Identifiant stable de la ligne dans la séance (un exercice du catalogue n'apparaît qu'une fois par séance). */
  id: string;
  exerciseId: string;
  sets: number;
  reps: string;
  /** Repos en secondes. */
  rest: number;
}

export interface CustomProgramSession {
  id: string;
  name: string;
  exercises: CustomProgramExercise[];
}

/** Programme personnalisé persisté localement (les presets sont résolus depuis `PROGRAM`). */
export interface CustomProgram {
  id: string;
  name: string;
  sessions: CustomProgramSession[];
  createdAt: number;
  updatedAt: number;
}

/** Vue unifiée programme prédéfini ou personnalisé, pour l'UI et les opérations. */
export interface ResolvedProgram {
  id: string;
  name: string;
  kind: ProgramKind;
  sessions: CustomProgramSession[];
  createdAt: number | null;
  updatedAt: number | null;
}

/**
 * Version du schéma mobile (v3 : séances actives et historique génériques pour
 * tout programme prédéfini ou personnalisé). Les états legacy `fullbody.v1` et
 * v2 (A/B uniquement) sont migrés sans perte au chargement.
 */
export const SCHEMA_VERSION = 3 as const;

/** Version précédente conservée pour la migration et l'import des exports v2. */
export const LEGACY_SCHEMA_VERSION_V2 = 2 as const;

/** Cible de démarrage d'une séance dans un programme prédéfini ou personnalisé. */
export interface WorkoutTarget {
  programId: string;
  sessionId: string;
}

export interface AppState {
  schemaVersion: typeof SCHEMA_VERSION;
  selectedSession: SessionId;
  active: ActiveWorkout | null;
  history: WorkoutLog[];
  settings: Settings;
  programs: CustomProgram[];
  /** `PRESET_PROGRAM_ID` ou identifiant d'un programme personnalisé. */
  selectedProgramId: string;
  /** Séance sélectionnée dans un programme personnalisé (`null` pour le prédéfini). */
  selectedProgramSessionId: string | null;
  /** Rappels de séance (P3.1, ajout rétrocompatible au schéma v3). */
  reminders: ReminderSettings;
}
