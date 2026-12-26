import { router, useLocalSearchParams } from 'expo-router';

import { ProgramDetailScreen } from '@/screens';

export default function ProgramDetailRoute() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const programId = Array.isArray(params.id) ? (params.id[0] ?? '') : (params.id ?? '');

  return (
    <ProgramDetailScreen
      programId={programId}
      onBack={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/programs');
      }}
      onStartSession={() => {
        router.push('/player');
      }}
      onEditSession={(sessionId) => {
        router.push({
          pathname: '/session/[programId]/[sessionId]',
          params: { programId, sessionId },
        });
      }}
      onOpenAccount={() => {
        router.push('/account');
      }}
    />
  );
}
