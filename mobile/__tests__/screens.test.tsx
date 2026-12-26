import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';
import type { BottomTabBarProps } from 'expo-router/tabs';

import ProgresScreen from '../app/(tabs)/progress';
import { defaultAppState } from '@/domain';
import { stateStore } from '@/storage';
import { ThemeProvider, useTheme } from '@/theme';
import { AppText, GlassTabBar } from '@/ui';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

jest.mock('react-native-gesture-handler', () => {
  const React = jest.requireActual('react') as typeof import('react');
  return {
    GestureHandlerRootView: ({ children }: { children?: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    GestureDetector: ({ children }: { children?: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    usePanGesture: () => ({}),
  };
});

jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: jest.fn(() => 'light'),
}));

function AccessibilityProbe() {
  const { accessibility, theme } = useTheme();
  return (
    <>
      <AppText testID="probe-motion">{accessibility.reduceMotion ? 'oui' : 'non'}</AppText>
      <AppText testID="probe-transparency">
        {accessibility.reduceTransparency ? 'oui' : 'non'}
      </AppText>
      <AppText testID="probe-contrast">{accessibility.highContrast ? 'oui' : 'non'}</AppText>
      <AppText testID="probe-line">{theme.colors.line}</AppText>
    </>
  );
}

function makeTabBarProps() {
  const routes = [
    { key: 'index-key', name: 'index' },
    { key: 'progress-key', name: 'progress' },
  ];
  const descriptors = {
    'index-key': { options: { title: 'Séances' }, route: routes[0] },
    'progress-key': { options: { title: 'Progrès' }, route: routes[1] },
  } as unknown as BottomTabBarProps['descriptors'];
  const emitter = {
    emit: jest.fn(() => ({ defaultPrevented: false })),
  } as unknown as BottomTabBarProps['emitter'];
  const navigateToTab = jest.fn();
  const props: BottomTabBarProps = {
    state: { index: 0, routes },
    descriptors,
    emitter,
    navigateToTab,
    insets: { top: 0, right: 0, bottom: 0, left: 0 },
  };
  return { props, emitter, navigateToTab };
}

describe('ProgresScreen', () => {
  beforeEach(async () => {
    stateStore.setState(defaultAppState());
    await stateStore.flush();
  });

  it('affiche le titre, la semaine et l’état vide soigné', async () => {
    await render(
      <ThemeProvider>
        <ProgresScreen />
      </ThemeProvider>
    );

    expect(screen.getByRole('header', { name: 'Progrès' })).toBeOnTheScreen();
    expect(screen.getByText('Cette semaine')).toBeOnTheScreen();
    expect(screen.getByText('Aucune séance pour l’instant')).toBeOnTheScreen();
    expect(
      screen.getByText(
        'Termine ta première séance : elle apparaîtra ici avec sa durée et tes séries validées.'
      )
    ).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Historique' })).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Repères de progression' })).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Réglages' })).toBeOnTheScreen();
  });
});

describe('GlassTabBar', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('expose deux onglets accessibles et navigue au toucher', async () => {
    const { props, emitter, navigateToTab } = makeTabBarProps();
    await render(
      <ThemeProvider>
        <GlassTabBar {...props} />
      </ThemeProvider>
    );

    const seances = screen.getByRole('tab', { name: 'Séances' });
    const progres = screen.getByRole('tab', { name: 'Progrès' });
    expect(seances).toBeOnTheScreen();
    expect(progres).toBeOnTheScreen();
    expect(seances.props.accessibilityState).toEqual({ selected: true });
    expect(progres.props.accessibilityState).toEqual({ selected: false });

    await fireEvent.press(seances);
    expect(navigateToTab).not.toHaveBeenCalled();

    await fireEvent.press(progres);
    expect(emitter.emit).toHaveBeenCalledWith({
      type: 'tabPress',
      target: 'progress-key',
      canPreventDefault: true,
    });
    expect(navigateToTab).toHaveBeenCalledWith('progress-key');
  });

  it('masque les routes href: null et respecte tabBarAccessibilityLabel et tabBarLabel fonction', async () => {
    const routes = [
      { key: 'index-key', name: 'index' },
      { key: 'hidden-key', name: 'hidden' },
      { key: 'progress-key', name: 'progress' },
    ];
    const descriptors = {
      'index-key': {
        options: { title: 'Séances', tabBarAccessibilityLabel: 'Onglet Séances' },
        route: routes[0],
      },
      'hidden-key': { options: { title: 'Masqué', href: null }, route: routes[1] },
      'progress-key': {
        options: {
          title: 'Progrès',
          tabBarLabel: ({ children }: { children: string }) => (
            <AppText variant="tabLabel">{children.toUpperCase()}</AppText>
          ),
        },
        route: routes[2],
      },
    } as unknown as BottomTabBarProps['descriptors'];
    const emitter = {
      emit: jest.fn(() => ({ defaultPrevented: false })),
    } as unknown as BottomTabBarProps['emitter'];
    const props: BottomTabBarProps = {
      state: { index: 0, routes },
      descriptors,
      emitter,
      navigateToTab: jest.fn(),
      insets: { top: 0, right: 0, bottom: 0, left: 0 },
    };

    await render(
      <ThemeProvider>
        <GlassTabBar {...props} />
      </ThemeProvider>
    );

    expect(screen.queryByRole('tab', { name: 'Masqué' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Onglet Séances' })).toBeOnTheScreen();
    expect(screen.getByRole('tab', { name: 'Progrès' })).toBeOnTheScreen();
    expect(screen.getByText('PROGRÈS')).toBeOnTheScreen();
  });

  it('retire le flou quand la transparence réduite est active sur les deux plateformes', async () => {
    const remove = jest.fn();
    jest.spyOn(AccessibilityInfo, 'addEventListener').mockReturnValue({ remove });
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    jest.spyOn(AccessibilityInfo, 'isReduceTransparencyEnabled').mockResolvedValue(true);
    if (Platform.OS === 'ios') {
      jest.spyOn(AccessibilityInfo, 'isDarkerSystemColorsEnabled').mockResolvedValue(false);
    } else {
      jest.spyOn(AccessibilityInfo, 'isHighTextContrastEnabled').mockResolvedValue(false);
    }

    const { props } = makeTabBarProps();
    await render(
      <ThemeProvider>
        <AccessibilityProbe />
        <GlassTabBar {...props} />
      </ThemeProvider>
    );

    if (Platform.OS === 'ios') {
      await waitFor(() => {
        expect(screen.getByTestId('probe-transparency')).toHaveTextContent('oui');
      });
    } else {
      // Android n'expose pas la transparence réduite : la barre reste sans flou.
      await waitFor(() => {
        expect(screen.getByTestId('probe-transparency')).toHaveTextContent('non');
      });
    }
    await waitFor(() => {
      expect(screen.queryByTestId('tabbar-blur')).toBeNull();
    });
  });

  it('applique le contraste élevé natif au thème', async () => {
    const remove = jest.fn();
    jest.spyOn(AccessibilityInfo, 'addEventListener').mockReturnValue({ remove });
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    jest.spyOn(AccessibilityInfo, 'isReduceTransparencyEnabled').mockResolvedValue(false);
    if (Platform.OS === 'ios') {
      jest.spyOn(AccessibilityInfo, 'isDarkerSystemColorsEnabled').mockResolvedValue(true);
    } else {
      jest.spyOn(AccessibilityInfo, 'isHighTextContrastEnabled').mockResolvedValue(true);
    }

    const { props } = makeTabBarProps();
    await render(
      <ThemeProvider>
        <AccessibilityProbe />
        <GlassTabBar {...props} />
      </ThemeProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('probe-contrast')).toHaveTextContent('oui');
    });
    // Contraste élevé du thème sombre (préférence par défaut).
    expect(screen.getByTestId('probe-line')).toHaveTextContent('rgba(255, 255, 255, 0.22)');
    expect(screen.queryByTestId('tabbar-blur')).toBeNull();
  });

  it('garde le flou sur iOS quand aucune préférence de réduction n’est active', async () => {
    const remove = jest.fn();
    jest.spyOn(AccessibilityInfo, 'addEventListener').mockReturnValue({ remove });
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    jest.spyOn(AccessibilityInfo, 'isReduceTransparencyEnabled').mockResolvedValue(false);
    if (Platform.OS === 'ios') {
      jest.spyOn(AccessibilityInfo, 'isDarkerSystemColorsEnabled').mockResolvedValue(false);
    } else {
      jest.spyOn(AccessibilityInfo, 'isHighTextContrastEnabled').mockResolvedValue(false);
    }

    const { props } = makeTabBarProps();
    await render(
      <ThemeProvider>
        <GlassTabBar {...props} />
      </ThemeProvider>
    );

    if (Platform.OS === 'ios') {
      expect(screen.getByTestId('tabbar-blur')).toBeOnTheScreen();
    } else {
      expect(screen.queryByTestId('tabbar-blur')).toBeNull();
    }
  });
});
