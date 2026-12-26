import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';

import { clearCoachCreatorDraft, readCoachCreatorDraft } from '@/coach';
import { SessionEditorScreen } from '@/screens';

/**
 * Route `/session/new` : ouvre l'éditeur de séance existant prérempli avec le
 * brouillon d'une proposition du coach IA, sans aucune sauvegarde automatique
 * (l'utilisateur doit actionner « Enregistrer »).
 */
export default function NewSessionRoute() {
  const params = useLocalSearchParams<{
    programId?: string | string[];
    draftId?: string | string[];
  }>();
  const programId = Array.isArray(params.programId)
    ? (params.programId[0] ?? '')
    : (params.programId ?? '');
  const draftId = Array.isArray(params.draftId)
    ? (params.draftId[0] ?? '')
    : (params.draftId ?? '');
  const [initialDraft] = useState(() => readCoachCreatorDraft(draftId));

  useEffect(
    () => () => {
      clearCoachCreatorDraft(draftId);
    },
    [draftId]
  );

  const close = () => {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/program/[id]', params: { id: programId } });
  };

  return (
    <>
      <Stack.Screen options={{ gestureEnabled: false, headerShown: false }} />
      <SessionEditorScreen
        programId={programId}
        sessionId=""
        initialDraft={initialDraft}
        onClose={close}
      />
    </>
  );
}
