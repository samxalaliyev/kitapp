import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';

import { LegalModal, type LegalType } from '@/components/LegalModal';
import { useAuth } from '@/lib/auth/AuthContext';
import { SUBSCRIPTIONS_ENABLED } from '@/lib/config/features';
import { FontSize, FontWeight, Radius, Spacing } from '@/lib/design';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { purchasesService, type StorePlanOffer } from '@/lib/monetization/purchases';
import type { SubscriptionPlan } from '@/lib/permissions/rbac';
import { playSound } from '@/lib/sound-service';
import { useAppTheme } from '@/lib/theme';

export interface SubscriptionPaywallModalProps {
  visible: boolean;
  onClose: () => void;
}

export function SubscriptionPaywallModal({
  visible,
  onClose,
}: SubscriptionPaywallModalProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const { t } = useLanguage();
  const { upgradeSubscription, restorePurchases, subscriptionPlan, isPremium, isAdmin } = useAuth();

  const [offers, setOffers] = useState<StorePlanOffer[]>([]);
  const [loadingOffers, setLoadingOffers] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlan>('premium_yearly');
  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [activeLegal, setActiveLegal] = useState<LegalType>(null);

  useEffect(() => {
    if (visible && isPremium) {
      Alert.alert(
        isAdmin ? '👑 Litera Admin' : '👑 Litera PRO',
        isAdmin ? t('energy_modal_pro_unlimited') : t('restore_success'),
      );
      onClose();
    }
  }, [visible, isPremium, isAdmin, onClose, t]);

  useEffect(() => {
    if (!visible || !SUBSCRIPTIONS_ENABLED) return;
    let mounted = true;
    setLoadingOffers(true);
    purchasesService
      .getOffers()
      .then((list) => {
        if (!mounted) return;
        setOffers(list);
        // Default to Yearly if available, otherwise first available plan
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
  }, [visible]);

  const selectedOffer = useMemo(
    () => offers.find((o) => o.plan === selectedPlan),
    [offers, selectedPlan],
  );

  if (!SUBSCRIPTIONS_ENABLED || !visible || isPremium) return null;

  const handleSubscribe = async () => {
    playSound('tap');
    setLoading(true);
    try {
      const result = await upgradeSubscription(selectedPlan, selectedOffer);
      if (result.userCancelled) {
        return;
      }
      if (result.success) {
        playSound('complete');
        Alert.alert('🌟 Litera Pro', t('restore_success'));
        onClose();
      }
    } catch (err: any) {
      Alert.alert(t('info'), err?.message || t('no_purchases_found'));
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
        onClose();
      } else {
        Alert.alert(t('restore_purchases'), t('no_purchases_found'));
      }
    } catch (err: any) {
      Alert.alert(t('info'), err?.message || t('no_purchases_found'));
    } finally {
      setRestoring(false);
    }
  };

  const getPlanMeta = (offer: StorePlanOffer) => {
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
    : subscriptionPlan === selectedPlan
    ? t('current_plan')
    : selectedOffer?.hasFreeTrial
    ? t('start_free_trial_btn').replace('{days}', String(selectedOffer.trialDays || 7))
    : t('subscribe_now');

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={styles.dismissOverlay} onPress={onClose} />

        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surface,
              borderColor: colors.surfaceBorder,
              paddingBottom: insets.bottom + Spacing.lg,
            },
          ]}
        >
          {/* Top Handle */}
          <View style={styles.handleContainer}>
            <View style={[styles.handle, { backgroundColor: colors.surfaceBorder }]} />
          </View>

          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerTitleWrap}>
              <View style={styles.brandPill}>
                <Feather name="award" size={12} color="#0d0f17" />
                <Text style={styles.brandPillText}>LITERA PRO</Text>
              </View>
              <Text style={[styles.title, { color: colors.text }]}>{t('premium_title')}</Text>
            </View>
            <Pressable
              onPress={onClose}
              style={[
                styles.closeBtn,
                { backgroundColor: colors.isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.06)' },
              ]}
              hitSlop={12}
            >
              <Feather name="x" size={20} color={colors.text} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
            <Text style={[styles.heroSub, { color: colors.textMuted }]}>
              {t('premium_sub')}
            </Text>

            {/* Feature Highlights (Litera Gold/Obsidian Card) */}
            <LinearGradient
              colors={colors.isDark ? ['#1b1610', '#121521'] : ['#fffbeb', '#f8fafc']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[styles.features, { borderColor: colors.isDark ? 'rgba(212, 175, 122, 0.32)' : '#fde68a' }]}
            >
              <View style={styles.featureRow}>
                <View style={styles.iconCircle}>
                  <Feather name="shield" size={15} color="#d4af7a" />
                </View>
                <Text style={[styles.featureText, { color: colors.text }]}>{t('feature_no_ads')}</Text>
              </View>

              <View style={styles.featureRow}>
                <View style={styles.iconCircle}>
                  <Feather name="zap" size={15} color="#d4af7a" />
                </View>
                <Text style={[styles.featureText, { color: colors.text }]}>{t('feature_unlimited_energy_trans')}</Text>
              </View>

              <View style={styles.featureRow}>
                <View style={styles.iconCircle}>
                  <Feather name="download" size={15} color="#d4af7a" />
                </View>
                <Text style={[styles.featureText, { color: colors.text }]}>{t('feature_unlimited_downloads')}</Text>
              </View>

              <View style={styles.featureRow}>
                <View style={styles.iconCircle}>
                  <Feather name="award" size={15} color="#d4af7a" />
                </View>
                <Text style={[styles.featureText, { color: colors.text }]}>{t('feature_league_xp_boost')}</Text>
              </View>

              <View style={styles.featureRow}>
                <View style={styles.iconCircle}>
                  <Feather name="type" size={15} color="#d4af7a" />
                </View>
                <Text style={[styles.featureText, { color: colors.text }]}>{t('feature_all_fonts_themes')}</Text>
              </View>
            </LinearGradient>

            {/* Dynamic 3-Plan Selection Cards */}
            {loadingOffers ? (
              <View style={styles.loadingWrap}>
                <ActivityIndicator size="small" color={colors.primary} />
              </View>
            ) : (
              <View style={styles.plansContainer}>
                {offers.map((offer) => {
                  const meta = getPlanMeta(offer);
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
                          backgroundColor: colors.surface,
                          borderColor: colors.surfaceBorder,
                        },
                        isActive && [
                          styles.planCardActive,
                          {
                            borderColor: colors.primary,
                            backgroundColor: colors.isDark ? 'rgba(212, 175, 122, 0.12)' : '#fef3c7',
                          },
                        ],
                        pressed && styles.pressed,
                      ]}
                    >
                      {meta.badge ? (
                        <View
                          style={[
                            styles.badgeDiscount,
                            !isYearly && { backgroundColor: colors.isDark ? '#334155' : '#64748b' },
                          ]}
                        >
                          <Text style={[styles.badgeDiscountText, !isYearly && { color: '#ffffff' }]}>
                            {meta.badge}
                          </Text>
                        </View>
                      ) : null}

                      <View style={styles.planRow}>
                        <View
                          style={[
                            styles.radioDot,
                            {
                              borderColor: isActive ? colors.primary : colors.surfaceBorder,
                              backgroundColor: isActive ? colors.primary : 'transparent',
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
                          <Text style={[styles.planPrice, { color: colors.primary }]}>
                            {offer.priceString}
                          </Text>
                          <Text style={[styles.planPeriod, { color: colors.textMuted }]}>
                            {meta.period}
                          </Text>
                        </View>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            )}

            {/* Primary CTA Button */}
            <Pressable
              onPress={handleSubscribe}
              disabled={loading || loadingOffers || offers.length === 0}
              style={({ pressed }) => [
                styles.subscribeBtn,
                (loading || loadingOffers || offers.length === 0) && { opacity: 0.6 },
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.subscribeBtnText}>{ctaLabel}</Text>
            </Pressable>

            {/* Cancel-Anytime Trust Signal */}
            <View style={styles.trustRow}>
              <Feather name="check-circle" size={13} color="#10b981" />
              <Text style={[styles.trustText, { color: colors.textMuted }]}>
                {t('cancel_anytime_trust')}
              </Text>
            </View>

            {/* Restore Purchases Button */}
            <Pressable
              onPress={handleRestore}
              disabled={restoring || loading}
              style={({ pressed }) => [styles.restoreBtn, pressed && styles.pressed]}
            >
              <Text style={[styles.restoreBtnText, { color: colors.primary }]}>
                {restoring ? t('connecting') : `🔄 ${t('restore_purchases')}`}
              </Text>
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
        </View>
      </View>

      <LegalModal
        visible={activeLegal !== null}
        type={activeLegal || 'privacy'}
        onClose={() => setActiveLegal(null)}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    justifyContent: 'flex-end',
  },
  dismissOverlay: {
    flex: 1,
  },
  sheet: {
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    borderTopWidth: 1,
    maxHeight: '92%',
    paddingHorizontal: Spacing.xl,
  },
  handleContainer: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.xs,
  },
  headerTitleWrap: {
    flex: 1,
  },
  brandBadge: {
    fontSize: 10,
    fontWeight: FontWeight.bold,
    letterSpacing: 1.5,
    marginBottom: 2,
  },
  brandPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#d4af7a',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: Radius.pill,
    marginBottom: 6,
  },
  brandPillText: {
    color: '#0d0f17',
    fontSize: 10,
    fontWeight: FontWeight.extrabold,
    letterSpacing: 1.2,
  },
  title: {
    fontSize: FontSize.xl,
    fontWeight: FontWeight.bold,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    paddingBottom: Spacing.xl,
  },
  heroSub: {
    fontSize: FontSize.sm,
    lineHeight: 20,
    marginBottom: Spacing.md,
  },
  features: {
    borderRadius: Radius.xl,
    borderWidth: 1,
    padding: Spacing.md,
    gap: 10,
    marginBottom: Spacing.lg,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  iconCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(212, 175, 122, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureText: {
    flex: 1,
    fontSize: FontSize.sm,
    fontWeight: FontWeight.medium,
  },
  loadingWrap: {
    paddingVertical: Spacing.xl,
    alignItems: 'center',
  },
  plansContainer: {
    gap: Spacing.sm,
    marginBottom: Spacing.lg,
  },
  planCard: {
    borderRadius: Radius.xl,
    borderWidth: 1.5,
    paddingHorizontal: Spacing.md,
    paddingVertical: 14,
    position: 'relative',
  },
  planCardActive: {
    borderWidth: 2,
  },
  badgeDiscount: {
    position: 'absolute',
    top: -10,
    right: 14,
    backgroundColor: '#d4af7a',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: Radius.pill,
  },
  badgeDiscountText: {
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
  radioDot: {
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
  subscribeBtn: {
    backgroundColor: '#d4af7a',
    paddingVertical: 16,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#d4af7a',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 5,
  },
  subscribeBtnText: {
    color: '#0d0f17',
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
  legalFooter: {
    borderTopWidth: 1,
    paddingTop: Spacing.md,
    marginTop: Spacing.xs,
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
});
