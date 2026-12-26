import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

export const EXPORT_SHARE_MESSAGES = {
  unavailable:
    'Le partage de fichiers n’est pas disponible sur cet appareil. Tu peux copier le JSON ci-dessous.',
  writeFailed: 'Impossible de préparer le fichier d’export. Tu peux copier le JSON ci-dessous.',
  shareFailed: 'Le partage du fichier a échoué. Tu peux copier le JSON ci-dessous.',
} as const;

const EXPORT_FILE_PATTERN = /^soma-export-\d{4}-\d{2}-\d{2}\.json$/;

export interface ExportShareOptions {
  mimeType: string;
  dialogTitle: string;
  UTI?: string;
}

export interface ExportShareDeps {
  writeFile?: (fileName: string, content: string) => Promise<string>;
  deleteFile?: (uri: string) => Promise<void> | void;
  isAvailable?: () => Promise<boolean>;
  shareFile?: (uri: string, options: ExportShareOptions) => Promise<void>;
}

export interface ExportCleanupDeps {
  listCacheFiles?: () => { uri: string; name: string }[];
  deleteCachedFile?: (file: { uri: string; name: string }) => void | Promise<void>;
}

export type ShareExportResult =
  | { ok: true; fileName: string; uri: string }
  | { ok: false; reason: 'unavailable' | 'write_failed' | 'share_failed'; message: string };

async function defaultWriteFile(fileName: string, content: string): Promise<string> {
  const file = new File(Paths.cache, fileName);
  file.create({ overwrite: true });
  await file.write(content);
  return file.uri;
}

function defaultDeleteFile(uri: string): void {
  const file = new File(uri);
  if (file.exists) file.delete();
}

function defaultListCacheFiles(): { uri: string; name: string }[] {
  return Paths.cache
    .list()
    .filter((entry): entry is File => entry instanceof File)
    .map((entry) => ({ uri: entry.uri, name: entry.name }));
}

/**
 * Purge les exports JSON orphelins laissés dans le cache de l'app (démarrage,
 * plantage pendant un partage). Ne lève jamais.
 */
export async function purgeOrphanExportFiles(deps: ExportCleanupDeps = {}): Promise<number> {
  const listCacheFiles = deps.listCacheFiles ?? defaultListCacheFiles;
  const deleteCachedFile = deps.deleteCachedFile ?? ((file) => defaultDeleteFile(file.uri));
  let deleted = 0;
  try {
    for (const file of listCacheFiles()) {
      if (!EXPORT_FILE_PATTERN.test(file.name)) continue;
      try {
        await deleteCachedFile(file);
        deleted += 1;
      } catch {
        // Un fichier déjà supprimé ou protégé ne doit pas bloquer le démarrage.
      }
    }
  } catch {
    return deleted;
  }
  return deleted;
}

/**
 * Écrit le JSON dans le cache de l'app, ouvre la feuille de partage système
 * (`expo-sharing`, inclus dans Expo Go) puis supprime le fichier temporaire dans
 * tous les cas. Ne lève jamais : renvoie un résultat classé pour que l'écran
 * propose le repli « copier le JSON ».
 */
export async function shareExportContent(
  content: string,
  fileName: string,
  deps: ExportShareDeps = {}
): Promise<ShareExportResult> {
  const isAvailable = deps.isAvailable ?? (() => Sharing.isAvailableAsync());
  const shareFile =
    deps.shareFile ??
    ((uri: string, options: ExportShareOptions) =>
      Sharing.shareAsync(uri, {
        mimeType: options.mimeType,
        dialogTitle: options.dialogTitle,
        UTI: options.UTI,
      }));
  const writeFile = deps.writeFile ?? defaultWriteFile;
  const deleteFile = deps.deleteFile ?? defaultDeleteFile;

  try {
    const available = await isAvailable();
    if (!available) {
      return { ok: false, reason: 'unavailable', message: EXPORT_SHARE_MESSAGES.unavailable };
    }
  } catch {
    return { ok: false, reason: 'unavailable', message: EXPORT_SHARE_MESSAGES.unavailable };
  }

  let uri: string;
  try {
    uri = await writeFile(fileName, content);
  } catch {
    return { ok: false, reason: 'write_failed', message: EXPORT_SHARE_MESSAGES.writeFailed };
  }

  try {
    await shareFile(uri, {
      mimeType: 'application/json',
      dialogTitle: 'Exporter mes données Soma',
      UTI: 'public.json',
    });
    return { ok: true, fileName, uri };
  } catch {
    return { ok: false, reason: 'share_failed', message: EXPORT_SHARE_MESSAGES.shareFailed };
  } finally {
    try {
      await deleteFile(uri);
    } catch {
      // Nettoyage best-effort : le fichier sera purgé au prochain démarrage sinon.
    }
  }
}
