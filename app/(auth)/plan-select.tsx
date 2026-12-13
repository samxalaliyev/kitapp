import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';

import { LegalModal, type LegalType } from '@/components/LegalModal';
import { useAuth } from '@/lib/auth/AuthContext';
import { SUBSCRIPTIONS_ENABLED } from '@/lib/config/features';
import { FontSize, FontWeight, Radius, Spacing } from '@/lib/design';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import {
  purchasesService,
  type RemoteCampaignConfig,
  type StorePlanOffer,
} from '@/lib/monetization/purchases';
import type { SubscriptionPlan } from '@/lib/permissions/rbac';
import { playSound } from '@/lib/sound-service';
import { useAppTheme } from '@/lib/theme';

function formatCountdown(endsAtIso?: string): string | null {
  if (!endsAtIso) return null;
  const diffMs = Date.parse(endsAtIso) - Date.now();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return null;
  const totalSec = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return days > 0 ? `${days}d ${pad(hours)}:${pad(mins)}:${pad(secs)}` : `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
}

export default function PlanSelectScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const { t, uiLang } = useLanguage();
  const { upgradeSubscription, restorePurchases } = useAuth();

  const [offers, setOffers] = useState<StorePlanOffer[]>([]);
  const [campaign, setCampaign] = useState<RemoteCampaignConfig | null>(null);
  const [countdownText, setCountdownText] = useState<string | null>(null);
  const [loadingOffers, setLoadingOffers] = useState(true);
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlan>('premium_yearly');
  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [activeLegal, setActiveLegal] = useState<LegalType>(null);

  useEffect(() => {
    if (!SUBSCRIPTIONS_ENABLED) {
      router.replace('/(tabs)');
      return;
    }
    let mounted = true;
    purchasesService
      .getOffers()
      .then((list) => {
        if (!mounted) return;
        setOffers(list);
        const activeCampaign = purchasesService.getActiveCampaign(uiLang);
        setCampaign(activeCampaign);
        setCountdownText(formatCountdown(activeCampaign?.endsAt));
        if (list.length > 0 && !list.some((o) => o.plan === selectedPlan)) {
          const yearly = list.find((o) => o.plan === 'premium_yearly');
          setSelectedPlan(yearly ? yearly.plan : list[0].plan);
        }
      })
      .finally(() => {
        if (mounted) setLoadingOffers(false);
      });
    return () => {
      mounted = false;
    };
  }, [router, uiLang]);

  useEffect(() => {
    if (!campaign?.endsAt) {
      setCountdownText(null);
      return;
    }
    const tick = () => {
      const formatted = formatCountdown(campaign.endsAt);
      setCountdownText(formatted);
      if (!formatted) {
        setCampaign(null);
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [campaign?.endsAt]);

  const selectedOffer = useMemo(
    () => offers.find((o) => o.plan === selectedPlan),
    [offers, selectedPlan],
  );

  if (!SUBSCRIPTIONS_ENABLED) {
    return null;
  }

  const handleContinue = async () => {
    playSound('tap');
    if (selectedPlan === 'free') {
      router.replace('/(tabs)');
      return;
    }

    setLoading(true);
    try {
      const res = await upgradeSubscription(selectedPlan, selectedOffer);
      if (res.userCancelled) {
        return;
      }
      if (res.success) {
        playSound('complete');
        Alert.alert(t('subscription_success_title'), t('subscription_success_msg'));
        router.replace('/(tabs)');
      }
    } catch (err: any) {
      Alert.alert(t('error'), err?.message || t('subscription_failed_msg'));
    } finally {
      setLoading(false);
    }
  };

  const handleRestore = async () => {
    playSound('tap');
    setRestoring(true);
    try {
      const res = await restorePurchases();
      if (res.hasActiveSubscription) {
        playSound('complete');
        Alert.alert('🌟 ' + t('restore_purchases'), t('restore_success'));
        router.replace('/(tabs)');
      } else {
        Alert.alert(t('restore_purchases'), t('no_purchases_found'));
      }
    } catch (err: any) {
      Alert.alert(t('error'), err?.message || t('clear_cache_error_msg'));
    } finally {
      setRestoring(false);
    }
  };

  const getOfferMeta = (offer: StorePlanOffer) => {
    if (offer.plan === 'premium_yearly') {
      return {
        title: t('plan_yearly_title'),
        period: t('plan_yearly_sub_period'),
        sub: offer.hasFreeTrial
          ? `${t('plan_yearly_trial_desc')} • ${offer.monthlyEquivalentString}${t('per_month')}`
          : `${offer.monthlyEquivalentString}${t('per_month')}`,
        badge:
          offer.savingsPercent > 0
            ? t('plan_save_badge').replace('{percent}', String(offer.savingsPercent))
            : t('plan_discount_badge'),
      };
    }
    if (offer.plan === 'premium_quarterly') {
      return {
        title: t('plan_quarterly_title'),
        period: t('plan_quarterly_period'),
        sub: `${offer.monthlyEquivalentString}${t('per_month')}`,
        badge:
          offer.savingsPercent > 0
            ? t('plan_save_badge').replace('{percent}', String(offer.savingsPercent))
            : null,
      };
    }
    return {
      title: t('plan_monthly_title'),
      period: t('per_month'),
      sub: t('plan_monthly_desc'),
      badge: null,
    };
  };

  const ctaLabel = loading
    ? t('connecting')
    : selectedPlan === 'free'
    ? t('plan_select_free_cta')
    : selectedOffer?.hasFreeTrial
    ? t('start_free_trial_btn').replace('{days}', String(selectedOffer.trialDays || 7))
    : t('plan_select_pro_cta');

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.bg,
          paddingTop: insets.top + Spacing.md,
          paddingBottom: insets.bottom + Spacing.md,
        },
      ]}
    >
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Remote Seasonal Campaign Banner (controlled via RevenueCat Offering Metadata) */}
        {campaign?.active ? (
          <View
            style={[
              styles.campaignBanner,
              {
                backgroundColor: colors.isDark ? 'rgba(220, 38, 38, 0.16)' : '#FEF2F2',
                borderColor: campaign.accentColor,
              },
            ]}
          >
            <View style={styles.campaignHeaderRow}>
              <View style={[styles.campaignBadge, { backgroundColor: campaign.accentColor }]}>
                <Feather name="gift" size={12} color="#FFFFFF" />
                <Text style={styles.campaignBadgeText}>{campaign.badge}</Text>
              </View>
              {countdownText ? (
                <View style={styles.campaignTimerPill}>
                  <Feather name="clock" size={12} color={campaign.accentColor} />
                  <Text style={[styles.campaignTimerText, { color: campaign.accentColor }]}>
                    {countdownText}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text style={[styles.campaignTitle, { color: colors.text }]}>{campaign.title}</Text>
            {campaign.subtitle ? (
              <Text style={[styles.campaignSub, { color: colors.textMuted }]}>{campaign.subtitle}</Text>
            ) : null}
          </View>
        ) : null}

        {/* Hero Card matching Litera's modern gold/obsidian aesthetic */}
        <LinearGradient
          colors={colors.isDark ? ['#1b1610', '#121521'] : ['#fffbeb', '#f8fafc']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.heroBanner, { borderColor: colors.isDark ? 'rgba(212, 175, 122, 0.3)' : '#fde68a' }]}
        >
          <View style={styles.heroPill}>
            <Feather name="award" size={13} color="#0d0f17" />
            <Text style={styles.heroPillText}>LITERA PRO</Text>
          </View>
          <Text style={[styles.title, { color: colors.text }]}>{t('plan_select_title')}</Text>
          <Text style={[styles.subtitle, { color: colors.textMuted }]}>{t('plan_select_sub')}</Text>

          <View style={styles.featureGrid}>
            {[
              { icon: 'shield' as const, label: t('feature_no_ads') },
              { icon: 'zap' as const, label: t('feature_unlimited_energy_trans') },
              { icon: 'download' as const, label: t('feature_unlimited_downloads') },
              { icon: 'award' as const, label: t('feature_league_xp_boost') },
              { icon: 'type' as const, label: t('feature_all_fonts_themes') },
            ].map((feat, idx) => (
              <View key={idx} style={styles.featureRow}>
                <View style={styles.featureIcon}>
                  <Feather name={feat.icon} size={14} color="#d4af7a" />
                </View>
                <Text style={[styles.featureText, { color: colors.text }]}>{feat.label}</Text>
              </View>
            ))}
          </View>
        </LinearGradient>

        {/* Dynamic Store Plans (Yearly, 3-Month, Monthly) */}
        {loadingOffers ? (
          <View style={styles.loaderBox}>
            <ActivityIndicator size="small" color={colors.primary} />
          </View>
        ) : (
          <View style={styles.plansWrapper}>
            {offers.map((offer) => {
              const meta = getOfferMeta(offer);
              const isActive = selectedPlan === offer.plan;
              const isYearly = offer.plan === 'premium_yearly';

              return (
                <Pressable
                  key={offer.plan}
                  onPress={() => {
                    playSound('tap');
                    setSelectedPlan(offer.plan);
                  }}
                  style={({ pressed }) => [
                    styles.planCard,
                    {
                      backgroundColor: isActive
                        ? colors.isDark
                          ? 'rgba(212, 175, 122, 0.14)'
                          : '#fef3c7'
                        : colors.surface,
                      borderColor: isActive ? '#d4af7a' : colors.surfaceBorder,
                      borderWidth: isActive ? 2 : 1.2,
                    },
                    pressed && styles.pressed,
                  ]}
                >
                  {meta.badge ? (
                    <View
                      style={[
                        styles.recommendBadge,
                        !isYearly && { backgroundColor: colors.isDark ? '#334155' : '#64748b' },
                      ]}
                    >
                      <Text style={[styles.recommendBadgeText, !isYearly && { color: '#ffffff' }]}>
                        {meta.badge}
                      </Text>
                    </View>
                  ) : null}

                  <View style={styles.planRow}>
                    <View
                      style={[
                        styles.radioCircle,
                        {
                          borderColor: isActive ? '#d4af7a' : colors.surfaceBorder,
                          backgroundColor: isActive ? '#d4af7a' : 'transparent',
                        },
                      ]}
                    >
                      {isActive ? <Feather name="check" size={12} color="#0d0f17" /> : null}
                    </View>

                    <View style={styles.planInfo}>
                      <Text style={[styles.planTitle, { color: colors.text }]}>{meta.title}</Text>
                      <Text style={[styles.planSub, { color: colors.textMuted }]}>{meta.sub}</Text>
                    </View>

                    <View style={styles.priceCol}>
                      <Text style={[styles.planPrice, { color: colors.primary }]}>{offer.priceString}</Text>
                      <Text style={[styles.planPeriod, { color: colors.textMuted }]}>{meta.period}</Text>
                    </View>
                  </View>
                </Pressable>
              );
            })}

            {/* Free Plan Option */}
            <Pressable
              onPress={() => {
                playSound('tap');
                setSelectedPlan('free');
              }}
              style={({ pressed }) => [
                styles.planCard,
                {
                  backgroundColor: colors.surface,
                  borderColor: selectedPlan === 'free' ? colors.primary : colors.surfaceBorder,
                  borderWidth: selectedPlan === 'free' ? 2 : 1.2,
                },
                pressed && styles.pressed,
              ]}
            >
              <View style={styles.planRow}>
                <View
                  style={[
                    styles.radioCircle,
                    {
                      borderColor: selectedPlan === 'free' ? colors.primary : colors.surfaceBorder,
                      backgroundColor: selectedPlan === 'free' ? colors.primary : 'transparent',
                    },
                  ]}
                >
                  {selectedPlan === 'free' ? <Feather name="check" size={12} color="#0d0f17" /> : null}
                </View>

                <View style={styles.planInfo}>
                  <Text style={[styles.planTitle, { color: colors.text }]}>{t('plan_free_title')}</Text>
                  <Text style={[styles.planSub, { color: colors.textMuted }]}>{t('plan_free_feat1')}</Text>
                </View>

                <View style={styles.priceCol}>
                  <Text style={[styles.planPrice, { color: colors.textMuted }]}>{t('plan_free_price')}</Text>
                </View>
              </View>
            </Pressable>
          </View>
        )}

        {/* Primary CTA */}
        <Pressable
          onPress={handleContinue}
          disabled={loading || loadingOffers}
          style={({ pressed }) => [
            styles.ctaBtn,
            { backgroundColor: selectedPlan === 'free' ? colors.surfaceBorder : '#d4af7a' },
            (loading || loadingOffers) && { opacity: 0.6 },
            pressed && styles.pressed,
          ]}
        >
          <Text
            style={[
              styles.ctaBtnText,
              { color: selectedPlan === 'free' ? colors.text : '#0d0f17' },
            ]}
          >
            {ctaLabel}
          </Text>
        </Pressable>

        {/* Cancel-Anytime Trust Bar */}
        {selectedPlan !== 'free' ? (
          <View style={styles.trustRow}>
            <Feather name="check-circle" size={13} color="#10b981" />
            <Text style={[styles.trustText, { color: colors.textMuted }]}>{t('cancel_anytime_trust')}</Text>
          </View>
        ) : null}

        {/* Restore & Skip */}
        <Pressable
          onPress={handleRestore}
          disabled={restoring || loading}
          style={({ pressed }) => [styles.restoreBtn, pressed && styles.pressed]}
        >
          <Text style={[styles.restoreBtnText, { color: colors.primary }]}>
            {restoring ? t('connecting') : `🔄 ${t('restore_purchases')}`}
          </Text>
        </Pressable>

        <Pressable onPress={() => router.replace('/(tabs)')} style={styles.skipBtn}>
          <Text style={[styles.skipBtnText, { color: colors.textMuted }]}>{t('plan_select_skip')}</Text>
        </Pressable>

        {/* Legal Disclosures */}
        <View style={[styles.legalFooter, { borderTopColor: colors.surfaceBorder }]}>
          <Text style={[styles.legalText, { color: colors.textMuted }]}>
            {t('subscription_disclaimer')}{'\n'}
            <Text style={[styles.legalLink, { color: colors.primary }]} onPress={() => setActiveLegal('terms')}>
              {t('terms_of_service')}
            </Text>
            {'  •  '}
            <Text style={[styles.legalLink, { color: colors.primary }]} onPress={() => setActiveLegal('privacy')}>
              {t('privacy_policy')}
            </Text>
          </Text>
        </View>
      </ScrollView>

      <LegalModal
        visible={!!activeLegal}
        type={activeLegal}
        onClose={() => setActiveLegal(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: Spacing.xl,
    paddingBottom: Spacing.xxl,
  },
  heroBanner: {
    borderRadius: 24,
    borderWidth: 1,
    padding: Spacing.lg,
    marginBottom: Spacing.lg,
  },
  heroPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#d4af7a',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
    marginBottom: Spacing.sm,
  },
  heroPillText: {
    color: '#0d0f17',
    fontSize: 10,
    fontWeight: FontWeight.extrabold,
    letterSpacing: 1.2,
  },
  title: {
    fontSize: FontSize.xl,
    fontWeight: FontWeight.extrabold,
    marginBottom: 4,
  },
  subtitle: {
    fontSize: FontSize.sm,
    lineHeight: 20,
    marginBottom: Spacing.md,
  },
  featureGrid: {
    gap: 8,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  featureIcon: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(212, 175, 122, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureText: {
    flex: 1,
    fontSize: FontSize.sm,
    fontWeight: FontWeight.medium,
  },
  loaderBox: {
    paddingVertical: Spacing.xl,
    alignItems: 'center',
  },
  plansWrapper: {
    gap: Spacing.sm,
    marginBottom: Spacing.lg,
  },
  planCard: {
    borderRadius: Radius.xl,
    paddingHorizontal: Spacing.md,
    paddingVertical: 14,
    position: 'relative',
  },
  recommendBadge: {
    position: 'absolute',
    top: -10,
    right: 14,
    backgroundColor: '#d4af7a',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: Radius.pill,
  },
  recommendBadgeText: {
    color: '#0d0f17',
    fontSize: 10,
    fontWeight: FontWeight.extrabold,
    letterSpacing: 0.4,
  },
  planRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  radioCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  planInfo: {
    flex: 1,
    gap: 2,
  },
  planTitle: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.bold,
  },
  planSub: {
    fontSize: FontSize.xs,
  },
  priceCol: {
    alignItems: 'flex-end',
  },
  planPrice: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.extrabold,
  },
  planPeriod: {
    fontSize: 11,
  },
  ctaBtn: {
    paddingVertical: 16,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#d4af7a',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 4,
  },
  ctaBtnText: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.extrabold,
  },
  trustRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: Spacing.sm,
  },
  trustText: {
    fontSize: FontSize.xs,
  },
  restoreBtn: {
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: Spacing.xs,
  },
  restoreBtnText: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.semibold,
  },
  skipBtn: {
    paddingVertical: 10,
    alignItems: 'center',
  },
  skipBtnText: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.medium,
  },
  legalFooter: {
    borderTopWidth: 1,
    paddingTop: Spacing.md,
    marginTop: Spacing.sm,
  },
  legalText: {
    fontSize: 11,
    lineHeight: 16,
    textAlign: 'center',
  },
  legalLink: {
    fontWeight: FontWeight.semibold,
    textDecorationLine: 'underline',
  },
  pressed: {
    opacity: 0.85,
  },
  campaignBanner: {
    borderRadius: Radius.lg,
    borderWidth: 1.5,
    padding: Spacing.md,
    gap: 6,
  },
  campaignHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  campaignBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  campaignBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: FontWeight.extrabold,
    letterSpacing: 0.4,
  },
  campaignTimerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  campaignTimerText: {
    fontSize: 12,
    fontWeight: FontWeight.extrabold,
    fontVariant: ['tabular-nums'],
  },
  campaignTitle: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.extrabold,
  },
  campaignSub: {
    fontSize: FontSize.xs,
    lineHeight: 17,
  },
});
