export type UserRole = 'free' | 'premium' | 'admin';
export type SubscriptionTier = 'free' | 'pro' | 'max';
export type SubscriptionPlan =
  | 'free'
  | 'premium_monthly'
  | 'premium_quarterly'
  | 'premium_yearly'
  | 'max_monthly'
  | 'max_yearly';
export type SubscriptionStatus = 'active' | 'canceled' | 'past_due' | 'expired';

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  avatarUrl?: string;
  role: UserRole;
  subscriptionPlan: SubscriptionPlan;
  subscriptionStatus: SubscriptionStatus;
  subscriptionExpiresAt?: string;
  createdAt: string;
}

export interface UserFeatureLimits {
  showAds: boolean;
  dailyTranslationLimit: number | 'unlimited';
  maxDownloadedBooks: number | 'unlimited';
  unlimitedStories: boolean;
  multiDeviceSync: boolean;
  unlockedFonts: string[];
  unlockedThemes: string[];
  aiTutorAccess: boolean;
}

export const BASE_FREE_TRANSLATION_LIMIT = 30;
export const BASE_FREE_DOWNLOAD_LIMIT = 1;

export function getSubscriptionTier(role?: UserRole, plan?: SubscriptionPlan): SubscriptionTier {
  if (role === 'admin' || plan === 'max_monthly' || plan === 'max_yearly') return 'max';
  if (
    role === 'premium' ||
    plan === 'premium_monthly' ||
    plan === 'premium_quarterly' ||
    plan === 'premium_yearly'
  ) {
    return 'pro';
  }
  return 'free';
}

export function isPremiumMember(role?: UserRole, plan?: SubscriptionPlan): boolean {
  return getSubscriptionTier(role, plan) !== 'free';
}

export function isMaxMember(role?: UserRole, plan?: SubscriptionPlan): boolean {
  return getSubscriptionTier(role, plan) === 'max';
}

export function isAdminUser(role?: UserRole): boolean {
  return role === 'admin';
}

export function shouldShowAds(role?: UserRole, plan?: SubscriptionPlan): boolean {
  return !isPremiumMember(role, plan);
}

export function getFeatureLimits(
  role?: UserRole,
  plan?: SubscriptionPlan,
  bonusTranslations = 0,
  bonusDownloads = 0,
  unlockedThemes: string[] = [],
): UserFeatureLimits {
  const tier = getSubscriptionTier(role, plan);
  if (tier === 'pro' || tier === 'max') {
    return {
      showAds: false,
      dailyTranslationLimit: 'unlimited',
      maxDownloadedBooks: 'unlimited',
      unlimitedStories: true,
      multiDeviceSync: true,
      unlockedFonts: ['serif', 'sans', 'georgia', 'poppins', 'outfit', 'rounded', 'merriweather', 'mono'],
      unlockedThemes: ['paper', 'sepia', 'cream', 'dark', 'black'],
      aiTutorAccess: tier === 'max',
    };
  }

  return {
    showAds: true,
    dailyTranslationLimit: BASE_FREE_TRANSLATION_LIMIT + bonusTranslations,
    maxDownloadedBooks: BASE_FREE_DOWNLOAD_LIMIT + bonusDownloads,
    unlimitedStories: true,
    multiDeviceSync: false,
    unlockedFonts: ['serif', 'sans', 'georgia'],
    unlockedThemes: ['paper', 'dark', ...unlockedThemes],
    aiTutorAccess: false,
  };
}
