import { router } from 'expo-router';

import { PrivacyScreen } from '@/screens';

export default function PrivacyRoute() {
  return (
    <PrivacyScreen
      onBack={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/account');
      }}
    />
  );
}
