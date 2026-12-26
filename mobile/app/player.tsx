import { router } from 'expo-router';
import { useCallback } from 'react';

import { PlayerScreen } from '@/player/PlayerScreen';

export default function PlayerRoute() {
  const close = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, []);

  return <PlayerScreen onClose={close} />;
}
