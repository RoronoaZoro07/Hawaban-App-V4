import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { LogBox, StatusBar } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useIconFonts } from '@/src/hooks/use-icon-fonts';
import { AuthProvider } from '@/src/auth';
import { ToastHost } from '@/src/components/Toast';
import { applyThemeMode, THEME_MODE_KEY, type ThemeMode, theme } from '@/src/theme';
import { storage } from '@/src/utils/storage';
// Import for its side-effect: registers the background location task
// so pings continue to flow when the app is backgrounded (dev/prod builds only).
import '@/src/tracking';

// Disable logbox errors etc so that users can see the app
// and agent works as expected.
LogBox.ignoreAllLogs(true);

// Keep the native splash visible from cold start until icon fonts register.
// Required because @expo/vector-icons' componentDidMount fallback fires
// Font.loadAsync against a broken vendor path if any <Icon> mounts before
// the family is registered — which throws on Android Expo Go.
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useIconFonts();
  const [themeReady, setThemeReady] = useState(false);

  useEffect(() => {
    (async () => {
      const stored = await storage.getItem<ThemeMode>(THEME_MODE_KEY, 'light');
      applyThemeMode(stored === 'dark' ? 'dark' : 'light');
      setThemeReady(true);
    })();
  }, []);

  useEffect(() => {
    if ((loaded || error) && themeReady) {
      SplashScreen.hideAsync();
    }
  }, [loaded, error, themeReady]);

  // If the CDN is unreachable we fall through on error rather than wedging
  // the app — icons will tofu, but the app still boots.
  if ((!loaded && !error) || !themeReady) return null;

  const isDark = theme.mode === 'dark';

  return (
    <SafeAreaProvider>
      <StatusBar
        barStyle={isDark ? 'light-content' : 'dark-content'}
        backgroundColor={isDark ? '#0F172A' : '#FFFFFF'}
      />
      <AuthProvider>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: isDark ? '#0F172A' : '#FFFFFF' },
          }}
        />
        <ToastHost />
      </AuthProvider>
    </SafeAreaProvider>
  );
}
