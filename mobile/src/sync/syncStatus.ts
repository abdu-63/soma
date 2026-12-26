import type { SyncPublicState } from './syncTypes';

function plural(count: number, singular: string, pluralLabel: string): string {
  return `${count} ${count <= 1 ? singular : pluralLabel}`;
}

function formatRelativeSyncTime(timestampMs: number, nowMs: number): string {
  const elapsed = Math.max(0, nowMs - timestampMs);
  if (elapsed < 45_000) return 'Synchronisé à l’instant';
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 60) return `Synchronisé il y a ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Synchronisé il y a ${hours} h`;
  const days = Math.floor(hours / 24);
  return `Synchronisé il y a ${plural(days, 'jour', 'jours')}`;
}

/** Libellé accessible et non technique de l'état de synchronisation. */
export function syncStatusLabel(syncState: SyncPublicState, nowMs: number): string {
  if (syncState.status === 'syncing') return 'Synchronisation…';
  if (syncState.status === 'error') {
    if (syncState.error?.kind === 'network') {
      return syncState.pendingCount > 0
        ? `Hors ligne — ${syncState.pendingCount} en attente`
        : 'Hors ligne';
    }
    return 'Erreur de synchronisation';
  }
  if (syncState.pendingCount > 0) {
    return plural(syncState.pendingCount, 'modification en attente', 'modifications en attente');
  }
  if (syncState.lastSyncedAt !== null) {
    return formatRelativeSyncTime(syncState.lastSyncedAt, nowMs);
  }
  return 'Pas encore synchronisé';
}
