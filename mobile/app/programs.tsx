import { router } from 'expo-router';

import { ProgramsScreen } from '@/screens';

export default function ProgramsRoute() {
  return (
    <ProgramsScreen
      onBack={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/');
      }}
      onOpenProgram={(programId) => {
        router.push({ pathname: '/program/[id]', params: { id: programId } });
      }}
      onImportShared={() => {
        router.push('/share');
      }}
    />
  );
}
