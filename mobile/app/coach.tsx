import { router } from 'expo-router';

import { storeCoachCreatorDraft } from '@/coach';
import { CoachScreen } from '@/screens';

export default function CoachRoute() {
  return (
    <CoachScreen
      onBack={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/progress');
      }}
      onOpenAccount={() => {
        router.push('/account');
      }}
      onOpenManualCreate={() => {
        router.push('/programs');
      }}
      onOpenCreator={({ programId, draft }) => {
        const draftId = storeCoachCreatorDraft(draft);
        router.push({
          pathname: '/session/new',
          params: { programId, draftId },
        });
      }}
    />
  );
}
