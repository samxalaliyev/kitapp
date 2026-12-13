import { Platform } from 'react-native';

/**
 * Litera Social Sharing & Deep Link Configuration
 *
 * Ensures every Instagram Story and external share directs viewers straight
 * to the Litera app (if installed) or Google Play / App Store.
 */
const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.literabooks.app';
const APP_STORE_URL = (process.env.EXPO_PUBLIC_APP_STORE_URL || '').trim();
const SMART_SHARE_URL = (process.env.EXPO_PUBLIC_SHARE_REDIRECT_URL || '').trim();

export const SOCIAL_CONFIG = {
  // Meta (Facebook / Instagram) Developer App ID for Instagram Stories attribution header
  FACEBOOK_APP_ID: process.env.EXPO_PUBLIC_FACEBOOK_APP_ID || '386123456789012',

  // App Scheme & Store URLs
  APP_SCHEME: 'litera',
  PLAY_STORE_URL,
  APP_STORE_URL,

  /**
   * Returns the live store URL for the current platform (never a dead domain).
   */
  getStoreUrl(): string {
    if (Platform.OS === 'ios' && APP_STORE_URL) {
      return APP_STORE_URL;
    }
    return PLAY_STORE_URL;
  },

  /**
   * Returns the clickable attribution URL for Instagram Stories and external shares.
   * Uses the deployed `share-redirect` smart link (opens app -> falls back to Play Store/App Store)
   * when `EXPO_PUBLIC_SHARE_REDIRECT_URL` is configured, otherwise links directly to the live store listing!
   */
  getBookUrl(bookId?: string): string {
    if (SMART_SHARE_URL) {
      const cleanId = (bookId || '').trim();
      return cleanId
        ? `${SMART_SHARE_URL}?bookId=${encodeURIComponent(cleanId)}`
        : SMART_SHARE_URL;
    }
    return this.getStoreUrl();
  },

  getDeepLink(bookId?: string): string {
    return bookId ? `litera://book/${bookId}` : 'litera://';
  },
};
