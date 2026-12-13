import '@/lib/typography';
import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import 'react-native-reanimated';

import { AuthProvider, useAuth } from '@/lib/auth/AuthContext';
import { crashReporter } from '@/lib/crash-reporter';
import { LanguageProvider, useLanguage } from '@/lib/i18n/LanguageContext';
import { ThemeProvider as AppThemeProvider, useAppTheme } from '@/lib/theme';

export {
  ErrorBoundary,
} from 'expo-router';

import * as Notifications from 'expo-notifications';
import {
  setupNotificationChannels,
  scheduleAllSmartReminders,
} from '@/lib/notifications/notification-service';
import { isNativeAdMobAvailable } from '@/lib/monetization/ad-guard';
import mobileAds from 'react-native-google-mobile-ads';
import { initSoundService } from '@/lib/sound-service';

// Initialize global crash reporter
crashReporter.init();

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const [loaded, error] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
    'CeraPro-Light': require('../assets/fonts/CeraPro-Light.otf'),
    'CeraPro-Medium': require('../assets/fonts/CeraPro-Medium.otf'),
    'CeraPro-Bold': require('../assets/fonts/CeraPro-Bold.otf'),
    'CeraPro-Black': require('../assets/fonts/CeraPro-Black.otf'),
    'CeraPro-Italic': require('../assets/fonts/CeraPro-Italic.otf'),
    'CeraPro-Regular': require('../assets/fonts/CeraPro-Medium.otf'),
    CeraPro: require('../assets/fonts/CeraPro-Medium.otf'),
  });

  useEffect(() => {
    if (error) throw error;
  }, [error]);

  if (!loaded) {
    return null;
  }

  return (
    <AppThemeProvider>
      <LanguageProvider>
        <AuthProvider>
          <RootLayoutNav />
        </AuthProvider>
      </LanguageProvider>
    </AppThemeProvider>
  );
}

function RootLayoutNav() {
  const router = useRouter();
  const { colors } = useAppTheme();
  const { ready, uiLang } = useLanguage();
  const { loading: authLoading } = useAuth();

  useEffect(() => {
    if (ready && !authLoading) {
      SplashScreen.hideAsync().catch(() => {});
      initSoundService().catch(() => {});
      // Defer non-critical background SDK initializations so first frame renders instantly
      const timer = setTimeout(() => {
        if (isNativeAdMobAvailable()) {
          try {
            mobileAds().initialize().catch(() => {});
          } catch {}
        }
        setupNotificationChannels().catch(() => {});
        scheduleAllSmartReminders(uiLang).catch(() => {});
      }, 600);
      return () => clearTimeout(timer);
    }
  }, [ready, authLoading, uiLang]);

  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      try {
        const data = response?.notification?.request?.content?.data as Record<string, any> | undefined;
        const notifType = String(data?.type || '');
        const screen = String(data?.screen || '');
        if (notifType === 'vocab_review' || screen === 'vocabulary') {
          router.push('/(tabs)/vocabulary');
        } else if (notifType === 'streak_alert' || screen === 'learn') {
          router.push('/(tabs)/learn');
        } else if (notifType === 'daily_reading' || notifType === 'inactivity' || screen === 'library') {
          router.push('/(tabs)/library');
        }
      } catch {}
    });
    return () => {
      sub.remove();
    };
  }, [router]);

  if (!ready) {
    return null;
  }

  return (
    <ThemeProvider value={colors.isDark ? DarkTheme : DefaultTheme}>
      <Stack
        initialRouteName="index"
        screenOptions={{ headerShown: false }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen
          name="onboarding/welcome"
          options={{ headerShown: false, gestureEnabled: false }}
        />
        <Stack.Screen
          name="onboarding/language"
          options={{ headerShown: false, gestureEnabled: false }}
        />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="(auth)/login" options={{ headerShown: false }} />
        <Stack.Screen name="(auth)/register" options={{ headerShown: false }} />
        <Stack.Screen name="book" options={{ headerShown: false }} />
        <Stack.Screen name="settings/language" options={{ headerShown: false }} />
        <Stack.Screen name="settings/ui-language" options={{ headerShown: false }} />
      </Stack>
    </ThemeProvider>
  );
}
