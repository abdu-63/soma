import { router } from 'expo-router';

import { ProgresScreen } from '@/screens';

export default function ProgresRoute() {
  return (
    <ProgresScreen
      onOpenAccount={() => {
        router.push('/account');
      }}
      onOpenPrivacy={() => {
        router.push('/privacy');
      }}
      onOpenCoach={() => {
        router.push('/coach');
      }}
    />
  );
}
