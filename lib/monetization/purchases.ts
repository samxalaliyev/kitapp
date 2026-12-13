/**
 * Litera Google Play Billing & Apple IAP Service (RevenueCat)
 *
 * Production-grade subscription engine:
 * - Supports 3 Litera Pro plans: Monthly, Quarterly (3-month), and Yearly (with 7-day free trial)
 * - Future-proofed with `pro` and `max` entitlements (for upcoming AI Tutor tier)
 * - Fetches dynamic localized store prices (`priceString`, currency, trial duration) from Google Play / App Store
 * - Strict production guard: NEVER grants fake/simulated premium in production builds
 * - Full Restore Purchases + real-time CustomerInfo listener + Supabase user ID binding
 */

import { Platform } from 'react-native';
import { crashReporter } from '@/lib/crash-reporter';
import type { SubscriptionPlan, SubscriptionTier } from '@/lib/permissions/rbac';

export const PRODUCT_IDS = {
  MONTHLY: 'litera_pro_monthly',
  QUARTERLY: 'litera_pro_quarterly',
  YEARLY: 'litera_pro_yearly',
  // Legacy IDs supported for seamless backward compatibility
  LEGACY_MONTHLY: 'litera_premium_monthly',
  LEGACY_YEARLY: 'litera_premium_yearly',
  // Future AI tier IDs
  MAX_MONTHLY: 'litera_max_monthly',
  MAX_YEARLY: 'litera_max_yearly',
} as const;

export const ENTITLEMENT_IDS = {
  PRO: 'pro',
  LITERA_PRO: 'litera_read_classic_books_pro',
  MAX: 'max',
  LEGACY_PREMIUM: 'premium',
} as const;

export interface RemoteCampaignConfig {
  active: boolean;
  badge: string;
  title: string;
  subtitle?: string;
  endsAt?: string;
  accentColor: string;
}

export interface StorePlanOffer {
  plan: 'premium_monthly' | 'premium_quarterly' | 'premium_yearly';
  productId: string;
  priceString: string;
  price: number;
  currencyCode: string;
  monthlyEquivalentString: string;
  hasFreeTrial: boolean;
  trialDays: number;
  savingsPercent: number;
  /** Raw RevenueCat PurchasesPackage object (undefined in dev fallback mode) */
  rcPackage?: any;
}

export interface PurchaseResult {
  success: boolean;
  plan?: SubscriptionPlan;
  tier?: SubscriptionTier;
  userCancelled?: boolean;
  errorMessage?: string;
}

export interface RestoreResult {
  success: boolean;
  hasActiveSubscription: boolean;
  activePlan?: SubscriptionPlan;
  tier?: SubscriptionTier;
  errorMessage?: string;
}

export interface EntitlementStatus {
  isPremium: boolean;
  plan: SubscriptionPlan;
  tier: SubscriptionTier;
  expiresAt?: string;
}

// Safely load react-native-purchases (unavailable in Expo Go or web)
let PurchasesSDK: any = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const mod = require('react-native-purchases');
  PurchasesSDK = mod.default || mod;
} catch {
  PurchasesSDK = null;
}

function getApiKey(): string {
  if (Platform.OS === 'ios') {
    return (process.env.EXPO_PUBLIC_REVENUECAT_APPLE_API_KEY || '').trim();
  }
  return (process.env.EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY || '').trim();
}

function mapProductIdToPlan(productId?: string | null): SubscriptionPlan {
  const id = (productId || '').toLowerCase();
  if (id.includes('max') && id.includes('year')) return 'max_yearly';
  if (id.includes('max') && id.includes('month')) return 'max_monthly';
  if (id.includes('quarter') || id.includes('3m') || id.includes('three')) return 'premium_quarterly';
  if (id.includes('month') && !id.includes('3')) return 'premium_monthly';
  return 'premium_yearly';
}

function extractEntitlementStatus(customerInfo: any): EntitlementStatus {
  const active = customerInfo?.entitlements?.active || {};
  const maxEnt = active[ENTITLEMENT_IDS.MAX];
  if (maxEnt) {
    return {
      isPremium: true,
      plan: mapProductIdToPlan(maxEnt.productIdentifier),
      tier: 'max',
      expiresAt: maxEnt.expirationDate || undefined,
    };
  }

  const proEnt =
    active[ENTITLEMENT_IDS.PRO] ||
    active[ENTITLEMENT_IDS.LITERA_PRO] ||
    active[ENTITLEMENT_IDS.LEGACY_PREMIUM];
  if (proEnt) {
    return {
      isPremium: true,
      plan: mapProductIdToPlan(proEnt.productIdentifier),
      tier: 'pro',
      expiresAt: proEnt.expirationDate || undefined,
    };
  }

  // Check any active entitlement as final safety net
  const activeKeys = Object.keys(active);
  if (activeKeys.length > 0) {
    const first = active[activeKeys[0]];
    return {
      isPremium: true,
      plan: mapProductIdToPlan(first.productIdentifier),
      tier: 'pro',
      expiresAt: first.expirationDate || undefined,
    };
  }

  return { isPremium: false, plan: 'free', tier: 'free' };
}

function formatMonthlyEquivalent(price: number, months: number, currencyCode: string, fallbackPriceString: string): string {
  const perMonth = price / months;
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: currencyCode || 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(perMonth);
  } catch {
    const symbolMatch = fallbackPriceString.match(/^[^0-9\s]+/);
    const symbol = symbolMatch ? symbolMatch[0] : '$';
    return `${symbol}${perMonth.toFixed(2)}`;
  }
}

function parseTrialDays(product: any): number {
  const intro = product?.introPrice || product?.defaultOption?.freePhase;
  if (!intro) return 0;

  // RevenueCat Android SubscriptionOption freePhase or introPrice
  if (typeof intro.price === 'number' && intro.price > 0) return 0;

  const periodUnit = String(intro.periodUnit || intro.billingPeriod?.unit || '').toUpperCase();
  const units = Number(intro.periodNumberOfUnits || intro.billingPeriod?.value || 0);
  if (!units) return 0;

  if (periodUnit === 'DAY') return units;
  if (periodUnit === 'WEEK') return units * 7;
  if (periodUnit === 'MONTH') return units * 30;
  return 0;
}

const DEV_FALLBACK_OFFERS: StorePlanOffer[] = [
  {
    plan: 'premium_yearly',
    productId: PRODUCT_IDS.YEARLY,
    priceString: '$29.99',
    price: 29.99,
    currencyCode: 'USD',
    monthlyEquivalentString: '$2.50',
    hasFreeTrial: true,
    trialDays: 7,
    savingsPercent: 58,
  },
  {
    plan: 'premium_quarterly',
    productId: PRODUCT_IDS.QUARTERLY,
    priceString: '$11.99',
    price: 11.99,
    currencyCode: 'USD',
    monthlyEquivalentString: '$4.00',
    hasFreeTrial: false,
    trialDays: 0,
    savingsPercent: 33,
  },
  {
    plan: 'premium_monthly',
    productId: PRODUCT_IDS.MONTHLY,
    priceString: '$5.99',
    price: 5.99,
    currencyCode: 'USD',
    monthlyEquivalentString: '$5.99',
    hasFreeTrial: false,
    trialDays: 0,
    savingsPercent: 0,
  },
];

function parseCampaignMetadata(
  metadata: Record<string, unknown> | null | undefined,
  lang?: string,
): RemoteCampaignConfig | null {
  if (!metadata || typeof metadata !== 'object') return null;

  const rawActive = metadata.promo_active;
  const isActive = rawActive === true || String(rawActive).toLowerCase() === 'true';
  if (!isActive) return null;

  const rawEndsAt = typeof metadata.promo_ends_at === 'string' ? metadata.promo_ends_at.trim() : '';
  if (rawEndsAt) {
    const endMs = Date.parse(rawEndsAt);
    if (Number.isFinite(endMs) && endMs <= Date.now()) {
      return null;
    }
  }

  const normalizedLang = (lang || '').toLowerCase().trim();
  const pickLocalized = (baseKey: string): string => {
    if (normalizedLang) {
      const locVal = metadata[`${baseKey}_${normalizedLang}`];
      if (typeof locVal === 'string' && locVal.trim()) return locVal.trim();
    }
    const baseVal = metadata[baseKey];
    return typeof baseVal === 'string' ? baseVal.trim() : '';
  };

  const badge = pickLocalized('promo_badge');
  const title = pickLocalized('promo_title');
  const subtitle = pickLocalized('promo_subtitle') || undefined;
  if (!badge && !title) return null;

  const rawAccent = typeof metadata.promo_accent === 'string' ? metadata.promo_accent.trim() : '';
  const accentColor = /^#[0-9a-fA-F]{6}$/.test(rawAccent) ? rawAccent : '#DC2626';

  return {
    active: true,
    badge: badge || 'SPECIAL OFFER',
    title: title || badge,
    subtitle,
    endsAt: rawEndsAt || undefined,
    accentColor,
  };
}

class PurchasesService {
  private isConfigured = false;
  private currentUserId: string | null = null;
  private cachedOffers: StorePlanOffer[] | null = null;
  private cachedOfferingMetadata: Record<string, unknown> | null = null;
  private listeners = new Set<(status: EntitlementStatus) => void>();
  private rcListenerRegistered = false;

  public isLiveBillingReady(): boolean {
    return Boolean(PurchasesSDK && getApiKey());
  }

  /**
   * Initializes RevenueCat and binds the authenticated Supabase user ID.
   */
  public async init(userId?: string): Promise<void> {
    const apiKey = getApiKey();
    if (!PurchasesSDK || !apiKey) {
      if (__DEV__ && !this.isConfigured) {
        console.log('[PurchasesService] Running in local dev mode (native SDK or API key not present).');
      }
      this.isConfigured = true;
      this.currentUserId = userId || null;
      return;
    }

    try {
      if (!this.isConfigured) {
        if (__DEV__ && PurchasesSDK.LOG_LEVEL) {
          PurchasesSDK.setLogLevel(PurchasesSDK.LOG_LEVEL.WARN);
        }
        await PurchasesSDK.configure({
          apiKey,
          appUserID: userId || undefined,
        });
        this.isConfigured = true;
        this.currentUserId = userId || null;

        if (!this.rcListenerRegistered && typeof PurchasesSDK.addCustomerInfoUpdateListener === 'function') {
          this.rcListenerRegistered = true;
          PurchasesSDK.addCustomerInfoUpdateListener((customerInfo: any) => {
            const status = extractEntitlementStatus(customerInfo);
            this.listeners.forEach((cb) => {
              try {
                cb(status);
              } catch {}
            });
          });
        }
      } else if (userId && userId !== this.currentUserId) {
        await PurchasesSDK.logIn(userId);
        this.currentUserId = userId;
      } else if (!userId && this.currentUserId) {
        try {
          await PurchasesSDK.logOut();
        } catch {}
        this.currentUserId = null;
      }
    } catch (error) {
      crashReporter.captureException(error, { extra: { context: 'PurchasesService.init' } });
    }
  }

  /**
   * Subscribe to real-time RevenueCat entitlement updates (renewals, expirations, restores).
   */
  public onEntitlementChange(listener: (status: EntitlementStatus) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Fetches localized store offerings (Monthly, Quarterly, Yearly) with dynamic regional prices.
   */
  public async getOffers(forceRefresh = false): Promise<StorePlanOffer[]> {
    if (this.cachedOffers && !forceRefresh) {
      return this.cachedOffers;
    }

    if (!this.isConfigured) {
      await this.init(this.currentUserId || undefined);
    }

    if (!this.isLiveBillingReady()) {
      return __DEV__ ? DEV_FALLBACK_OFFERS : [];
    }

    try {
      const offerings = await PurchasesSDK.getOfferings();
      if (offerings?.current?.metadata && typeof offerings.current.metadata === 'object') {
        this.cachedOfferingMetadata = offerings.current.metadata as Record<string, unknown>;
      } else {
        this.cachedOfferingMetadata = null;
      }
      const packages: any[] = offerings?.current?.availablePackages || [];
      if (packages.length === 0) {
        return __DEV__ ? DEV_FALLBACK_OFFERS : [];
      }

      const findPkg = (
        targetIds: string[],
        packageTypes: string[],
      ) =>
        packages.find((p: any) => {
          const id = String(p?.product?.identifier || '').toLowerCase();
          const type = String(p?.packageType || '').toUpperCase();
          return (
            targetIds.some((t) => id === t || id.startsWith(`${t}:`)) ||
            packageTypes.includes(type)
          );
        });

      const monthlyPkg = findPkg(
        [PRODUCT_IDS.MONTHLY, PRODUCT_IDS.LEGACY_MONTHLY],
        ['MONTHLY'],
      );
      const quarterlyPkg = findPkg(
        [PRODUCT_IDS.QUARTERLY],
        ['THREE_MONTH'],
      );
      const yearlyPkg = findPkg(
        [PRODUCT_IDS.YEARLY, PRODUCT_IDS.LEGACY_YEARLY],
        ['ANNUAL'],
      );

      const monthlyBasePrice = Number(monthlyPkg?.product?.price || 5.99);
      const offers: StorePlanOffer[] = [];

      if (yearlyPkg?.product) {
        const prod = yearlyPkg.product;
        const price = Number(prod.price || 0);
        const savings =
          monthlyBasePrice > 0 && price > 0
            ? Math.max(0, Math.round((1 - price / (monthlyBasePrice * 12)) * 100))
            : 58;
        const trialDays = parseTrialDays(prod);
        offers.push({
          plan: 'premium_yearly',
          productId: prod.identifier,
          priceString: prod.priceString,
          price,
          currencyCode: prod.currencyCode || 'USD',
          monthlyEquivalentString: formatMonthlyEquivalent(price, 12, prod.currencyCode, prod.priceString),
          hasFreeTrial: trialDays > 0,
          trialDays,
          savingsPercent: savings,
          rcPackage: yearlyPkg,
        });
      }

      if (quarterlyPkg?.product) {
        const prod = quarterlyPkg.product;
        const price = Number(prod.price || 0);
        const savings =
          monthlyBasePrice > 0 && price > 0
            ? Math.max(0, Math.round((1 - price / (monthlyBasePrice * 3)) * 100))
            : 33;
        const trialDays = parseTrialDays(prod);
        offers.push({
          plan: 'premium_quarterly',
          productId: prod.identifier,
          priceString: prod.priceString,
          price,
          currencyCode: prod.currencyCode || 'USD',
          monthlyEquivalentString: formatMonthlyEquivalent(price, 3, prod.currencyCode, prod.priceString),
          hasFreeTrial: trialDays > 0,
          trialDays,
          savingsPercent: savings,
          rcPackage: quarterlyPkg,
        });
      }

      if (monthlyPkg?.product) {
        const prod = monthlyPkg.product;
        const price = Number(prod.price || 0);
        const trialDays = parseTrialDays(prod);
        offers.push({
          plan: 'premium_monthly',
          productId: prod.identifier,
          priceString: prod.priceString,
          price,
          currencyCode: prod.currencyCode || 'USD',
          monthlyEquivalentString: prod.priceString,
          hasFreeTrial: trialDays > 0,
          trialDays,
          savingsPercent: 0,
          rcPackage: monthlyPkg,
        });
      }

      if (offers.length > 0) {
        this.cachedOffers = offers;
        return offers;
      }

      return __DEV__ ? DEV_FALLBACK_OFFERS : [];
    } catch (error) {
      crashReporter.captureException(error, { extra: { context: 'PurchasesService.getOffers' } });
      return __DEV__ ? DEV_FALLBACK_OFFERS : [];
    }
  }

  /**
   * Returns the active remote promotional campaign configured via RevenueCat
   * Offerings -> default -> Metadata (zero rebuild, zero backend load).
   */
  public getActiveCampaign(lang?: string): RemoteCampaignConfig | null {
    return parseCampaignMetadata(this.cachedOfferingMetadata, lang);
  }

  /**
   * Triggers the official Google Play / App Store billing sheet for the chosen plan.
   */
  public async purchase(plan: SubscriptionPlan, offer?: StorePlanOffer): Promise<PurchaseResult> {
    if (plan === 'free') {
      return { success: true, plan: 'free', tier: 'free' };
    }

    if (!this.isConfigured) {
      await this.init(this.currentUserId || undefined);
    }

    // Strict Production Guard: NEVER simulate a free purchase outside __DEV__
    if (!this.isLiveBillingReady()) {
      if (__DEV__) {
        await new Promise((res) => setTimeout(res, 400));
        return { success: true, plan, tier: 'pro' };
      }
      return {
        success: false,
        errorMessage: 'Store billing is currently unavailable. Please try again later.',
      };
    }

    try {
      let packageToPurchase = offer?.rcPackage || null;

      if (!packageToPurchase) {
        const offers = await this.getOffers();
        const match = offers.find((o) => o.plan === plan);
        packageToPurchase = match?.rcPackage || null;
      }

      const targetProductId =
        plan === 'premium_yearly'
          ? PRODUCT_IDS.YEARLY
          : plan === 'premium_quarterly'
          ? PRODUCT_IDS.QUARTERLY
          : PRODUCT_IDS.MONTHLY;

      const purchaseInfo = packageToPurchase
        ? await PurchasesSDK.purchasePackage(packageToPurchase)
        : await PurchasesSDK.purchaseProduct(targetProductId);

      const status = extractEntitlementStatus(purchaseInfo?.customerInfo);
      if (status.isPremium) {
        return { success: true, plan: status.plan, tier: status.tier };
      }

      return {
        success: false,
        errorMessage: 'Subscription entitlement could not be verified.',
      };
    } catch (error: any) {
      if (error?.userCancelled) {
        return { success: false, userCancelled: true };
      }
      crashReporter.captureException(error, { extra: { context: 'PurchasesService.purchase', plan } });
      return { success: false, errorMessage: error?.message || 'Payment failed' };
    }
  }

  /**
   * Restores user's existing Google Play / App Store subscriptions across devices.
   */
  public async restore(): Promise<RestoreResult> {
    if (!this.isConfigured) {
      await this.init(this.currentUserId || undefined);
    }

    if (!this.isLiveBillingReady()) {
      if (__DEV__) {
        await new Promise((res) => setTimeout(res, 400));
        return { success: true, hasActiveSubscription: false };
      }
      return {
        success: false,
        hasActiveSubscription: false,
        errorMessage: 'Store billing is currently unavailable.',
      };
    }

    try {
      const customerInfo = await PurchasesSDK.restorePurchases();
      const status = extractEntitlementStatus(customerInfo);

      return {
        success: true,
        hasActiveSubscription: status.isPremium,
        activePlan: status.isPremium ? status.plan : undefined,
        tier: status.tier,
      };
    } catch (error: any) {
      crashReporter.captureException(error, { extra: { context: 'PurchasesService.restore' } });
      return {
        success: false,
        hasActiveSubscription: false,
        errorMessage: error?.message || 'Failed to restore purchases',
      };
    }
  }

  /**
   * Checks active subscription entitlement status directly from RevenueCat.
   */
  public async checkStatus(): Promise<EntitlementStatus> {
    if (!this.isLiveBillingReady()) {
      return { isPremium: false, plan: 'free', tier: 'free' };
    }

    try {
      const customerInfo = await PurchasesSDK.getCustomerInfo();
      return extractEntitlementStatus(customerInfo);
    } catch {
      return { isPremium: false, plan: 'free', tier: 'free' };
    }
  }
}

export const purchasesService = new PurchasesService();
