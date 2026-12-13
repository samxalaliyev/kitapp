import { Alert, Platform } from 'react-native';
import { getUILanguage } from '@/lib/i18n/settings';
import { getUITranslation } from '@/lib/i18n/translations';
import {
  RewardedAd,
  RewardedInterstitialAd,
  RewardedAdEventType,
  AdEventType,
  TestIds,
} from 'react-native-google-mobile-ads';

import { isNativeAdMobAvailable } from '@/lib/monetization/ad-guard';

export type RewardType =
  | 'energy_reward'
  | 'refill_hearts'
  | 'translate_sentence'
  | 'bonus_translations'
  | 'bonus_download'
  | 'unlock_theme';

export interface WatchAdOptions {
  type: RewardType;
  onSuccess: (rewardBonus: number) => void;
  onFallback?: () => void;
}

// 1. Long High-Paying Rewarded Video Ad (20-30s) for Energy (+10 ⚡) and Hearts (+3 ❤️)
const REWARDED_ID = __DEV__
  ? TestIds.REWARDED
  : (process.env.EXPO_PUBLIC_ADMOB_REWARDED_ID || 'ca-app-pub-8755646993189983/6190967776');

let rewardedInstance: RewardedAd | null = null;
let isRewardedLoaded = false;

function loadRewarded() {
  if (!isNativeAdMobAvailable()) return;
  try {
    rewardedInstance = RewardedAd.createForAdRequest(REWARDED_ID, {
      requestNonPersonalizedAdsOnly: true,
    });

    rewardedInstance.addAdEventListener(RewardedAdEventType.LOADED, () => {
      isRewardedLoaded = true;
      if (__DEV__) console.log('[AdMob] Rewarded Video Ad loaded (Long 20-30s)');
    });

    rewardedInstance.addAdEventListener(AdEventType.ERROR, (error) => {
      isRewardedLoaded = false;
      if (__DEV__) console.warn('[AdMob] Rewarded load error:', error);
    });

    rewardedInstance.load();
  } catch (e) {
    if (__DEV__) console.warn('[AdMob] Rewarded creation error:', e);
  }
}

// 2. Short Rewarded Interstitial Ad (Max 10s, Skippable after 5s) for Sentence Translation
const REWARDED_INTERSTITIAL_ID = __DEV__
  ? TestIds.REWARDED_INTERSTITIAL
  : (process.env.EXPO_PUBLIC_ADMOB_REWARDED_INTERSTITIAL_ID ||
     'ca-app-pub-8755646993189983/6793603003');

let rewardedInterstitialInstance: RewardedInterstitialAd | null = null;
let isRewardedInterstitialLoaded = false;

function loadRewardedInterstitial() {
  if (!isNativeAdMobAvailable()) return;
  try {
    rewardedInterstitialInstance = RewardedInterstitialAd.createForAdRequest(
      REWARDED_INTERSTITIAL_ID,
      { requestNonPersonalizedAdsOnly: true },
    );

    rewardedInterstitialInstance.addAdEventListener(RewardedAdEventType.LOADED, () => {
      isRewardedInterstitialLoaded = true;
      if (__DEV__) console.log('[AdMob] Rewarded Interstitial Ad loaded (Short 5-10s)');
    });

    rewardedInterstitialInstance.addAdEventListener(AdEventType.ERROR, (error) => {
      isRewardedInterstitialLoaded = false;
      if (__DEV__) console.warn('[AdMob] Rewarded Interstitial load error:', error);
    });

    rewardedInterstitialInstance.load();
  } catch (e) {
    if (__DEV__) console.warn('[AdMob] Rewarded Interstitial creation error:', e);
  }
}

// Preload both on startup
loadRewarded();
loadRewardedInterstitial();

/**
 * Triggers a short AdMob ad (max 10 seconds, skippable after 5 seconds) specifically for sentence translation.
 * When closed (after 5s) or completed, triggers onSuccess to reveal the translated sentence.
 */
export function watchShortSentenceAd({
  onSuccess,
  onFallback,
}: {
  onSuccess: () => void;
  onFallback?: () => void;
}): void {
  if (
    isNativeAdMobAvailable() &&
    isRewardedInterstitialLoaded &&
    rewardedInterstitialInstance
  ) {
    let rewarded = false;

    const unsubEarned = rewardedInterstitialInstance.addAdEventListener(
      RewardedAdEventType.EARNED_REWARD,
      () => {
        if (!rewarded) {
          rewarded = true;
          onSuccess();
        }
      },
    );

    const unsubClosed = rewardedInterstitialInstance.addAdEventListener(
      AdEventType.CLOSED,
      () => {
        unsubEarned();
        unsubClosed();
        isRewardedInterstitialLoaded = false;
        loadRewardedInterstitial(); // Preload next
        if (!rewarded) {
          rewarded = true;
          onSuccess();
        }
      },
    );

    try {
      rewardedInterstitialInstance.show();
      return;
    } catch (e) {
      if (__DEV__) console.warn('[AdMob] Rewarded Interstitial show error:', e);
    }
  }

  // If native ad not ready or in Expo Go, delegate to the 5s-skippable in-app modal
  if (onFallback) {
    onFallback();
    return;
  }

  onSuccess();
}

/**
 * Triggers a real Google AdMob Long Rewarded Video Ad (20-30s).
 * Used for High-Value rewards:
 *  - 'energy_reward' -> +10 ⚡ Enerji Balansı
 *  - 'refill_hearts' -> +3 ❤️ Can (Duolingo stili)
 *  - 'bonus_translations' -> +10 Söz Tərcüməsi
 *  - 'bonus_download' -> +1 Oflayn Kitab
 */
export function watchRewardedAd({ type, onSuccess, onFallback }: WatchAdOptions): void {
  // If sentence translation was called via watchRewardedAd, redirect to short 5-10s ad
  if (type === 'translate_sentence') {
    watchShortSentenceAd({
      onSuccess: () => onSuccess(1),
      onFallback,
    });
    return;
  }

  const bonusAmount =
    type === 'energy_reward'
      ? 30
      : type === 'bonus_translations'
      ? 10
      : type === 'refill_hearts'
      ? 3
      : 1;

  const showRewardSuccessAlert = (rewardType: RewardType) => {
    getUILanguage()
      .then((lang) => {
        const title =
          rewardType === 'refill_hearts'
            ? getUITranslation(lang, 'rewarded_hearts_claim')
            : rewardType === 'energy_reward'
            ? getUITranslation(lang, 'rewarded_ad_claim_btn')
            : '🎉 Litera';
        const msg =
          rewardType === 'energy_reward'
            ? '+30 ⚡'
            : rewardType === 'refill_hearts'
            ? '+3 ❤️'
            : rewardType === 'bonus_translations'
            ? '+10'
            : '+1';
        Alert.alert(title, msg);
      })
      .catch(() => {});
  };

  if (isNativeAdMobAvailable() && isRewardedLoaded && rewardedInstance) {
    let earned = false;

    const unsubscribeEarned = rewardedInstance.addAdEventListener(
      RewardedAdEventType.EARNED_REWARD,
      () => {
        earned = true;
        onSuccess(bonusAmount);
        showRewardSuccessAlert(type);
      },
    );

    const unsubscribeClosed = rewardedInstance.addAdEventListener(
      AdEventType.CLOSED,
      () => {
        unsubscribeEarned();
        unsubscribeClosed();
        isRewardedLoaded = false;
        loadRewarded(); // Preload next
      },
    );

    try {
      rewardedInstance.show();
      return;
    } catch (e) {
      if (__DEV__) console.warn('[AdMob] Rewarded show error, using fallback:', e);
    }
  }

  // If custom fallback provided, delegate to it
  if (onFallback) {
    onFallback();
    return;
  }

  // Localized fallback dialog if offline or ad not loaded
  getUILanguage()
    .then((lang) => {
      const title =
        type === 'refill_hearts'
          ? getUITranslation(lang, 'watch_ad_hearts_btn')
          : getUITranslation(lang, 'watch_ad_energy_refill');
      const desc =
        type === 'refill_hearts'
          ? getUITranslation(lang, 'rewarded_hearts_title')
          : getUITranslation(lang, 'rewarded_ad_sub');
      const cancelLabel = getUITranslation(lang, 'cancel_btn');
      const claimLabel = getUITranslation(lang, 'continue_btn');

      Alert.alert(title, desc, [
        { text: cancelLabel, style: 'cancel' },
        {
          text: claimLabel,
          onPress: () => {
            onSuccess(bonusAmount);
            showRewardSuccessAlert(type);
          },
        },
      ]);
    })
    .catch(() => {
      onSuccess(bonusAmount);
    });
}
