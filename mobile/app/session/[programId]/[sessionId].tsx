import { Stack, router, useLocalSearchParams } from 'expo-router';

import { SessionEditorScreen } from '@/screens';

export default function SessionEditorRoute() {
  const params = useLocalSearchParams<{
    programId?: string | string[];
    sessionId?: string | string[];
  }>();
  const programId = Array.isArray(params.programId)
    ? (params.programId[0] ?? '')
    : (params.programId ?? '');
  const sessionId = Array.isArray(params.sessionId)
    ? (params.sessionId[0] ?? '')
    : (params.sessionId ?? '');

  const close = () => {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/program/[id]', params: { id: programId } });
  };

  return (
    <>
      <Stack.Screen options={{ gestureEnabled: false, headerShown: false }} />
      <SessionEditorScreen programId={programId} sessionId={sessionId} onClose={close} />
    </>
  );
}
