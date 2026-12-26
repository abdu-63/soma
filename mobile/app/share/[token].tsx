import { router, useLocalSearchParams } from 'expo-router';

import { ShareImportScreen } from '@/screens';
import { resolveShareRouteToken } from '@/share';

function firstParam(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

/** Route universelle `/share/<token>` (et `/share/<token>?t=…`). */
export default function ShareTokenRoute() {
  const params = useLocalSearchParams<{
    token?: string | string[];
    t?: string | string[];
  }>();
  const rawToken = firstParam(params.token);
  const rawT = firstParam(params.t);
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
