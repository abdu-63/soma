import type { SessionSaveInput } from '@/domain';

/**
 * Brouillon transitoire entre l'écran Coach (aperçu d'une proposition) et
 * l'écran d'édition de séance (`/session/new`). Rien n'est persisté ni
 * enregistré dans `stateStore` avant l'action « Enregistrer » du créateur.
 */
const drafts = new Map<string, SessionSaveInput>();
let sequence = 0;

export function storeCoachCreatorDraft(draft: SessionSaveInput): string {
  sequence += 1;
  const id = `coach-draft-${Date.now().toString(36)}-${sequence}`;
  drafts.set(id, {
    name: draft.name,
    exercises: draft.exercises.map((exercise) => ({ ...exercise })),
  });
  return id;
}

export function readCoachCreatorDraft(id: string | null | undefined): SessionSaveInput | null {
  if (!id) return null;
  const draft = drafts.get(id);
  if (!draft) return null;
  return {
    name: draft.name,
    exercises: draft.exercises.map((exercise) => ({ ...exercise })),
  };
}

export function clearCoachCreatorDraft(id: string | null | undefined): void {
  if (!id) return;
  drafts.delete(id);
}
