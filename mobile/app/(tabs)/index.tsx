import { router } from 'expo-router';

import { SeancesScreen } from '@/screens';

export default function SeancesRoute() {
  return (
    <SeancesScreen
      onStart={() => {
        router.push('/player');
      }}
      onOpenPrograms={() => {
        router.push('/programs');
      }}
      onOpenCoach={() => {
        router.push('/coach');
      }}
    />
  );
}
