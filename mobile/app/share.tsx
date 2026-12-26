import { router, useLocalSearchParams } from 'expo-router';

import { ShareImportScreen } from '@/screens';
import { resolveShareRouteToken } from '@/share';

export default function ShareRoute() {
  const params = useLocalSearchParams<{
    token?: string | string[];
    t?: string | string[];
  }>();
  const rawToken = Array.isArray(params.token) ? params.token[0] : params.token;
  const rawT = Array.isArray(params.t) ? params.t[0] : params.t;
  const initialToken = resolveShareRouteToken(rawToken, rawT) ?? rawToken ?? rawT ?? null;

  return (
    <ShareImportScreen
      initialToken={initialToken}
      onClose={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/programs');
      }}
      onImported={(programId) => {
        router.replace({ pathname: '/program/[id]', params: { id: programId } });
      }}
    />
  );
}
