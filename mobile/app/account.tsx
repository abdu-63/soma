import { router } from 'expo-router';

import { AccountScreen } from '@/screens';

export default function AccountRoute() {
  return (
    <AccountScreen
      onBack={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/progress');
      }}
    />
  );
}
