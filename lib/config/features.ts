import { Platform } from 'react-native';

/**
 * Centralized Feature Flags for Production Releases
 *
 * `SUBSCRIPTIONS_ENABLED`:
 * Automatically active when the RevenueCat API key is configured for the current platform
 * (or in local `__DEV__` builds for UI testing). If an EAS production build is ever created
 * without a live RevenueCat API key, subscription UI stays safely hidden to guarantee
 * Google Play / App Store Payments Policy compliance.
 */
const HAS_BILLING_KEY =
  Platform.OS === 'ios'
    ? Boolean(process.env.EXPO_PUBLIC_REVENUECAT_APPLE_API_KEY?.trim())
    : Boolean(process.env.EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY?.trim());

export const SUBSCRIPTIONS_ENABLED = HAS_BILLING_KEY || __DEV__;
