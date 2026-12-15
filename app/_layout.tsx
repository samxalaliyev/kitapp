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
    // App-wide UI & Modern Sans (SIL OFL — Plus Jakarta Sans)
    'PlusJakartaSans-Light': require('@expo-google-fonts/plus-jakarta-sans/300Light/PlusJakartaSans_300Light.ttf'),
    'PlusJakartaSans-Regular': require('@expo-google-fonts/plus-jakarta-sans/400Regular/PlusJakartaSans_400Regular.ttf'),
    'PlusJakartaSans-Medium': require('@expo-google-fonts/plus-jakarta-sans/500Medium/PlusJakartaSans_500Medium.ttf'),
    'PlusJakartaSans-SemiBold': require('@expo-google-fonts/plus-jakarta-sans/600SemiBold/PlusJakartaSans_600SemiBold.ttf'),
    'PlusJakartaSans-Bold': require('@expo-google-fonts/plus-jakarta-sans/700Bold/PlusJakartaSans_700Bold.ttf'),
    'PlusJakartaSans-ExtraBold': require('@expo-google-fonts/plus-jakarta-sans/800ExtraBold/PlusJakartaSans_800ExtraBold.ttf'),
    'PlusJakartaSans-Italic': require('@expo-google-fonts/plus-jakarta-sans/400Regular_Italic/PlusJakartaSans_400Regular_Italic.ttf'),
    // Editorial Reading & Story Card Typefaces (100% SIL OFL)
    'Lora-Regular': require('@expo-google-fonts/lora/400Regular/Lora_400Regular.ttf'),
    'Lora-Bold': require('@expo-google-fonts/lora/700Bold/Lora_700Bold.ttf'),
    'Lora-Italic': require('@expo-google-fonts/lora/400Regular_Italic/Lora_400Regular_Italic.ttf'),
    'Literata-Regular': require('@expo-google-fonts/literata/400Regular/Literata_400Regular.ttf'),
    'Literata-Italic': require('@expo-google-fonts/literata/400Regular_Italic/Literata_400Regular_Italic.ttf'),
    'EBGaramond-Regular': require('@expo-google-fonts/eb-garamond/400Regular/EBGaramond_400Regular.ttf'),
    'EBGaramond-Italic': require('@expo-google-fonts/eb-garamond/400Regular_Italic/EBGaramond_400Regular_Italic.ttf'),
    'PlayfairDisplay-Regular': require('@expo-google-fonts/playfair-display/400Regular/PlayfairDisplay_400Regular.ttf'),
    'PlayfairDisplay-Bold': require('@expo-google-fonts/playfair-display/700Bold/PlayfairDisplay_700Bold.ttf'),
    'PlayfairDisplay-Italic': require('@expo-google-fonts/playfair-display/400Regular_Italic/PlayfairDisplay_400Regular_Italic.ttf'),
    'CormorantGaramond-Medium': require('@expo-google-fonts/cormorant-garamond/500Medium/CormorantGaramond_500Medium.ttf'),
    'CormorantGaramond-Italic': require('@expo-google-fonts/cormorant-garamond/500Medium_Italic/CormorantGaramond_500Medium_Italic.ttf'),
    'LibreBaskerville-Regular': require('@expo-google-fonts/libre-baskerville/400Regular/LibreBaskerville_400Regular.ttf'),
    'LibreBaskerville-Italic': require('@expo-google-fonts/libre-baskerville/400Regular_Italic/LibreBaskerville_400Regular_Italic.ttf'),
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
