import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Linking,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AdBannerContainer } from '@/components/AdBannerContainer';
import { FullscreenAdModal } from '@/components/FullscreenAdModal';
import { RewardedVideoPlayerModal } from '@/components/RewardedVideoPlayerModal';
import { watchRewardedAd } from '@/lib/monetization/rewarded-ads';
import { REWARD_AD_ENERGY } from '@/lib/gamification/energy';
import {
  LeaderboardModal,
  ReadingChallengesModal,
} from '@/components/gamification/LeaguesChallengesModal';
import { IOSOptionPickerModal, type OptionItem } from '@/components/iOSOptionPickerModal';
import { LegalModal, type LegalType } from '@/components/LegalModal';
import { SubscriptionPaywallModal } from '@/components/SubscriptionPaywallModal';
import { useAuth } from '@/lib/auth/AuthContext';
import { SUBSCRIPTIONS_ENABLED } from '@/lib/config/features';
import { FontSize, FontWeight, Radius, Spacing } from '@/lib/design';
import { clearTranslationCache } from '@/lib/i18n/cache';
import { getLanguage, SUPPORTED_LANGUAGES, type LanguageCode } from '@/lib/i18n/constants';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import type { TranslationKey } from '@/lib/i18n/translations';
import {
  getNotificationPreferences,
  requestNotificationPermissions,
  saveNotificationPreferences,
  sendInstantTestNotification,
} from '@/lib/notifications/notification-service';
import {
  FONT_SIZE_PX,
  getReaderSettings,
  saveReaderSettings,
  type FontFamilyChoice,
  type FontSizeLevel,
} from '@/lib/reader/settings';
import { isSoundEffectsEnabled, setSoundEffectsEnabled, playSound } from '@/lib/sound-service';
import { syncCloudData } from '@/lib/sync/sync-service';
import { useAppTheme, type ThemeMode } from '@/lib/theme';

interface SettingRowProps {
  iconName: keyof typeof Feather.glyphMap;
  iconColor?: string;
  iconBgColor?: string;
  label: string;
  value?: string;
  onPress?: () => void;
  danger?: boolean;
  isLast?: boolean;
  rightElement?: React.ReactNode;
}

function SettingRow({
  iconName,
  iconColor = '#d4af7a',
  iconBgColor = 'rgba(212, 175, 122, 0.12)',
  label,
  value,
  onPress,
  danger,
  isLast,
  rightElement,
}: SettingRowProps) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      style={({ pressed }) => [
        styles.settingRow,
        !isLast && { borderBottomWidth: 0.5, borderBottomColor: 'rgba(255, 255, 255, 0.08)' },
        pressed && onPress ? styles.pressed : undefined,
      ]}
      onPress={() => {
        playSound('tap');
        onPress?.();
      }}
      disabled={!onPress}
    >
      <View style={styles.settingLeft}>
        <View style={[styles.iconBadge, { backgroundColor: iconBgColor }]}>
          <Feather name={iconName} size={16} color={danger ? '#ef4444' : iconColor} />
        </View>
        <Text
          style={[
            styles.settingLabel,
            { color: danger ? colors.danger : colors.text },
          ]}
        >
          {label}
        </Text>
      </View>

      <View style={styles.settingRight}>
        {rightElement ? (
          rightElement
        ) : (
          <>
            {value ? (
              <Text
                style={[styles.settingValue, { color: colors.textMuted }]}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {value}
              </Text>
            ) : null}
            {onPress ? (
              <Feather name="chevron-right" size={16} color={colors.textSubtle} />
            ) : null}
          </>
        )}
      </View>
    </Pressable>
  );
}

function SettingGroup({
  title,
  children,
}: {
  title?: string;
  children: React.ReactNode;
}) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.groupContainer}>
      {title ? (
        <Text style={[styles.groupHeaderTitle, { color: colors.textMuted }]}>
          {title.toUpperCase()}
        </Text>
      ) : null}
      <View
        style={[
          styles.groupCard,
          {
            backgroundColor: colors.surface,
            borderColor: colors.surfaceBorder,
          },
        ]}
      >
        {children}
      </View>
    </View>
  );
}

type PickerType = 'theme' | 'fontSize' | 'fontFamily' | 'targetLang' | 'uiLang' | 'notifTime' | null;

export default function SettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { mode, setMode, colors } = useAppTheme();
  const { targetLang, uiLang, setTargetLang, setUILang, setLanguage, t } = useLanguage();
  const {
    user,
    profile,
    subscriptionPlan,
    isPremium,
    isAdmin,
    energy,
    energyCap,
    refillEnergy,
    logout,
    deleteAccount,
    restorePurchases,
  } = useAuth();

  const [fontSize, setFontSizeState] = useState<FontSizeLevel>('normal');
  const [fontFamily, setFontFamilyState] = useState<FontFamilyChoice>('sans');
  const [paywallVisible, setPaywallVisible] = useState(false);
  const [rewardAdVisible, setRewardAdVisible] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [restoringPurchases, setRestoringPurchases] = useState(false);

  // Notification Preferences State
  const [notifEnabled, setNotifEnabled] = useState(true);
  const [notifTime, setNotifTime] = useState('20:00');

  // Active Picker Modal State
  const [activePicker, setActivePicker] = useState<PickerType>(null);
  const [activeLegal, setActiveLegal] = useState<LegalType>(null);
  const [leaderboardVisible, setLeaderboardVisible] = useState(false);
  const [challengesVisible, setChallengesVisible] = useState(false);

  const [soundEnabled, setSoundEnabled] = useState(true);

  useEffect(() => {
    setSoundEnabled(isSoundEffectsEnabled());
  }, []);

  const handleToggleSound = async (val: boolean) => {
    setSoundEnabled(val);
    await setSoundEffectsEnabled(val);
    if (val) {
      playSound('pop_on');
    }
  };

  useEffect(() => {
    getNotificationPreferences().then((p) => {
      setNotifEnabled(p.enabled);
      setNotifTime(p.time);
    });
  }, []);

  const handleToggleNotification = async (val: boolean) => {
    playSound(val ? 'pop_on' : 'pop_off');
    if (val) {
      const granted = await requestNotificationPermissions();
      if (!granted) {
        Alert.alert(t('error'), t('notification_permission_denied'));
        return;
      }
    }
    setNotifEnabled(val);
    await saveNotificationPreferences(val, notifTime, uiLang);
  };

  const handleSelectNotifTime = async (time: string) => {
    setNotifTime(time);
    setActivePicker(null);
    await saveNotificationPreferences(notifEnabled, time, uiLang);
  };

  useEffect(() => {
    let cancelled = false;
    getReaderSettings().then((s) => {
      if (cancelled) return;
      setFontSizeState(s.fontSize);
      setFontFamilyState(s.fontFamily);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSync = async () => {
    if (!user) {
      router.push('/(auth)/login' as any);
      return;
    }
    setSyncing(true);
    try {
      const res = await syncCloudData(user.id, true);
      if (res.error) {
        Alert.alert(t('sync_success_title'), res.error);
      } else {
        Alert.alert(t('sync_success_title'), t('sync_success_msg'));
      }
    } finally {
      setSyncing(false);
    }
  };

  const clearCache = useCallback(() => {
    Alert.alert(
      t('clear_cache'),
      t('clear_cache_confirm_msg'),
      [
        { text: t('cancel_btn') || t('not_now'), style: 'cancel' },
        {
          text: t('clear_cache'),
          style: 'destructive',
          onPress: async () => {
            try {
              await clearTranslationCache(user?.id);
              Alert.alert(t('clear_cache_success_title'), t('clear_cache_success_msg'));
            } catch {
              Alert.alert(t('error'), t('clear_cache_error_msg'));
            }
          },
        },
      ],
    );
  }, [t, user?.id]);

  const handleDeleteAccount = useCallback(() => {
    Alert.alert(
      t('delete_account_confirm_title'),
      t('delete_account_confirm_msg'),
      [
        { text: t('cancel_btn'), style: 'cancel' },
        {
          text: t('delete_account_confirm_yes'),
          style: 'destructive',
          onPress: async () => {
            await deleteAccount();
          },
        },
      ],
    );
  }, [deleteAccount, t]);

  const handleRateApp = useCallback(async () => {
    const playStoreUrl = 'https://play.google.com/store/apps/details?id=com.literabooks.app';
    const canOpen = await Linking.canOpenURL('market://details?id=com.literabooks.app');
    if (canOpen) {
      Linking.openURL('market://details?id=com.literabooks.app');
    } else {
      Linking.openURL(playStoreUrl);
    }
  }, []);

  const handleShareApp = useCallback(async () => {
    try {
      await Share.share({
        message: t('share_app_msg'),
      });
    } catch { }
  }, [t]);

  const handleOpenPrivacy = useCallback(() => {
    setActiveLegal('privacy');
  }, []);

  const handleOpenTerms = useCallback(() => {
    setActiveLegal('terms');
  }, []);

  const handleRestorePurchases = useCallback(async () => {
    if (restoringPurchases) return;
    setRestoringPurchases(true);
    try {
      const res = await restorePurchases();
      if (res.hasActiveSubscription) {
        Alert.alert('🌟 ' + t('restore_purchases'), t('restore_success'));
      } else {
        Alert.alert(t('restore_purchases'), t('no_purchases_found'));
      }
    } catch (err: any) {
      Alert.alert(t('error'), err?.message || t('clear_cache_error_msg'));
    } finally {
      setRestoringPurchases(false);
    }
  }, [restorePurchases, restoringPurchases, t]);

  const planBadgeText = isAdmin
    ? 'ADMIN'
    : subscriptionPlan === 'premium_yearly'
      ? t('plan_yearly').toUpperCase()
      : subscriptionPlan === 'premium_monthly'
        ? t('plan_monthly').toUpperCase()
        : t('plan_free_badge');

  // Dynamic Multi-language Helpers for Readers & Settings
  const sizeLabelKey: Record<FontSizeLevel, TranslationKey> = {
    small: 'size_small',
    normal: 'size_normal',
    large: 'size_large',
    xlarge: 'size_xlarge',
  };
  const getFontSizeDisplay = (lvl: FontSizeLevel) => `${t(sizeLabelKey[lvl])} (${FONT_SIZE_PX[lvl]}px)`;

  const fontFamilyKey: Record<FontFamilyChoice, TranslationKey> = {
    sans: 'font_sans_label',
    serif: 'font_serif_label',
    sofia: 'font_sofia_label',
    outfit: 'font_outfit_label',
    cabin: 'font_cabin_label',
  };
  const getFontFamilyDisplay = (choice: FontFamilyChoice) => t(fontFamilyKey[choice]);

  // Options Data for Pickers
  const themeOptions: OptionItem<ThemeMode>[] = [
    { id: 'system', label: t('theme_system_label') },
    { id: 'dark', label: t('theme_dark_label') },
    { id: 'light', label: t('theme_light_label') },
  ];

  const fontSizeOptions: OptionItem<FontSizeLevel>[] = [
    { id: 'small', label: getFontSizeDisplay('small') },
    { id: 'normal', label: getFontSizeDisplay('normal') },
    { id: 'large', label: getFontSizeDisplay('large') },
    { id: 'xlarge', label: getFontSizeDisplay('xlarge') },
  ];

  const fontFamilyOptions: OptionItem<FontFamilyChoice>[] = [
    { id: 'sans', label: getFontFamilyDisplay('sans') },
    { id: 'serif', label: getFontFamilyDisplay('serif') },
    { id: 'sofia', label: getFontFamilyDisplay('sofia') },
    { id: 'outfit', label: getFontFamilyDisplay('outfit') },
    { id: 'cabin', label: getFontFamilyDisplay('cabin') },
  ];

  const currentTargetLang = getLanguage(targetLang);
  const currentUILang = getLanguage(uiLang);

  const languageOptions: OptionItem<LanguageCode>[] = SUPPORTED_LANGUAGES.map((l) => ({
    id: l.code,
    label: `${l.flag} ${l.nativeLabel}`,
    subLabel: l.label,
  }));

  const notifTimeOptions: OptionItem<string>[] = [
    { id: '08:00', label: `08:00 (${t('time_morning')})` },
    { id: '09:00', label: `09:00 (${t('time_morning')})` },
    { id: '13:00', label: `13:00 (${t('time_afternoon')})` },
    { id: '18:00', label: `18:00 (${t('time_evening')})` },
    { id: '19:00', label: `19:00 (${t('time_evening')})` },
    { id: '20:00', label: `20:00 (${t('time_evening')})` },
    { id: '21:00', label: `21:00 (${t('time_night')})` },
    { id: '22:00', label: `22:00 (${t('time_night')})` },
  ];

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingTop: insets.top + Spacing.md, paddingBottom: insets.bottom + 120 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <Text style={[styles.pageTitle, { color: colors.text }]}>{t('profile_title')}</Text>

        {/* ==================================================================== */}
        {/* PROFILE ROW */}
        {/* ==================================================================== */}
        {!user ? (
          /* Unauthenticated Guest Card */
          <View
            style={[
              styles.profileCard,
              { backgroundColor: colors.surface, borderColor: colors.surfaceBorder },
            ]}
          >
            <View style={styles.profileTopRow}>
              <View style={[styles.avatarBadge, { backgroundColor: colors.primaryBg }]}>
                <Feather name="user" size={24} color={colors.primary} />
              </View>
              <View style={styles.profileMainInfo}>
                <Text style={[styles.profileName, { color: colors.text }]}>
                  {t('guest_user')}
                </Text>
                <Text style={[styles.profileEmail, { color: colors.textMuted }]}>
                  {t('guest_sub')}
                </Text>
              </View>
            </View>

            <Pressable
              onPress={() => router.push('/(auth)/login' as any)}
              style={({ pressed }) => [
                styles.primaryPillBtn,
                { backgroundColor: colors.primary },
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.primaryPillBtnText, { color: '#0d0f17' }]}>
                {t('login_register_btn')}
              </Text>
            </Pressable>
          </View>
        ) : (
          /* Authenticated User Card */
          <View
            style={[
              styles.profileCard,
              {
                backgroundColor: colors.surface,
                borderColor: isPremium ? colors.primary : colors.surfaceBorder,
              },
            ]}
          >
            <View style={styles.profileTopRow}>
              <View style={[styles.avatarBadge, { backgroundColor: colors.primaryBg }]}>
                <Text style={[styles.avatarLetter, { color: colors.primary }]}>
                  {profile?.displayName?.[0]?.toUpperCase() || user.email?.[0]?.toUpperCase() || 'U'}
                </Text>
              </View>

              <View style={styles.profileMainInfo}>
                <Text style={[styles.profileName, { color: colors.text }]}>
                  {profile?.displayName || user.email?.split('@')[0]}
                </Text>
                <Text style={[styles.profileEmail, { color: colors.textMuted }]}>
                  {user.email}
                </Text>
              </View>

              <View
                style={[
                  styles.planBadge,
                  { backgroundColor: isPremium ? colors.primary : colors.surfaceBorder },
                ]}
              >
                <Text style={[styles.planBadgeText, { color: isPremium ? '#0d0f17' : colors.textMuted }]}>
                  {planBadgeText}
                </Text>
              </View>
            </View>

            {/* Daily Energy Progress Bar for Free Users */}
            {!isPremium ? (
              <View style={styles.usageBarSection}>
                <View style={styles.usageLabelRow}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Feather name="zap" size={13} color="#f59e0b" style={{ marginRight: 5 }} />
                    <Text style={[styles.usageTitle, { color: colors.textMuted }]}>
                      {t('daily_energy_balance')}
                    </Text>
                  </View>
                  <Text style={[styles.usageCount, { color: '#f59e0b', fontWeight: FontWeight.bold }]}>
                    {energy} / {energyCap} ⚡
                  </Text>
                </View>

                <View style={[styles.progressTrack, { backgroundColor: colors.surfaceBorder }]}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        width: `${Math.min(100, Math.max(5, Math.round((energy / energyCap) * 100)))}%`,
                        backgroundColor: energy <= 10 ? colors.danger : '#f59e0b',
                      },
                    ]}
                  />
                </View>

                <Pressable
                  onPress={() => {
                    watchRewardedAd({
                      type: 'energy_reward',
                      onSuccess: async () => {
                        await refillEnergy(REWARD_AD_ENERGY);
                      },
                      onFallback: () => {
                        setRewardAdVisible(true);
                      },
                    });
                  }}
                  style={({ pressed }) => [
                    styles.watchAdSubRow,
                    pressed && styles.pressed,
                  ]}
                >
                  <Feather name="play-circle" size={14} color="#f59e0b" />
                  <Text style={[styles.watchAdSubText, { color: '#f59e0b' }]}>
                    {t('watch_ad_energy_refill')}
                  </Text>
                </Pressable>
              </View>
            ) : null}

            {/* Full-width Standalone Cloud Sync Button */}
            <View style={styles.syncRowWrap}>
              <Pressable
                onPress={handleSync}
                disabled={syncing}
                style={({ pressed }) => [
                  styles.fullSyncBtn,
                  { backgroundColor: colors.surfaceBorder },
                  pressed && styles.pressed,
                ]}
              >
                <Feather name="cloud" size={15} color={colors.text} style={{ marginRight: 8 }} />
                <Text style={[styles.fullSyncBtnText, { color: colors.text }]}>
                  {syncing ? t('syncing_btn') : t('cloud_sync_btn')?.replace('☁️', '')?.trim()}
                </Text>
              </Pressable>
            </View>
          </View>
        )}

        {/* Google Ad Banner for Free Users */}
        <AdBannerContainer onUpgradePress={() => setPaywallVisible(true)} />

        {/* ==================================================================== */}
        {/* GROUP 0: LEAGUES & DAILY CHALLENGES */}
        {/* ==================================================================== */}
        <SettingGroup title={t('section_leagues_challenges')}>
          <SettingRow
            iconName="award"
            iconColor="#fbbf24"
            iconBgColor="rgba(251, 191, 36, 0.15)"
            label={t('weekly_league_setting')}
            value={t('top_10_rank')}
            onPress={() => setLeaderboardVisible(true)}
          />
          <SettingRow
            iconName="zap"
            iconColor="#f97316"
            iconBgColor="rgba(249, 115, 22, 0.15)"
            label={t('challenges_setting')}
            value={`7 & 28 ${t('challenge_days_unit')} 🔥`}
            onPress={() => setChallengesVisible(true)}
            isLast
          />
        </SettingGroup>

        {/* ==================================================================== */}
        {/* GROUP 1: READING & THEME */}
        {/* ==================================================================== */}
        <SettingGroup title={t('section_reading_theme')}>
          <SettingRow
            iconName="moon"
            label={t('theme_mode')}
            value={mode === 'system' ? t('mode_system') : mode === 'dark' ? t('mode_dark') : t('mode_light')}
            onPress={() => setActivePicker('theme')}
          />
          <SettingRow
            iconName="type"
            label={t('font_size')}
            value={getFontSizeDisplay(fontSize)}
            onPress={() => setActivePicker('fontSize')}
          />
          <SettingRow
            iconName="edit-3"
            label={t('font_family')}
            value={getFontFamilyDisplay(fontFamily)}
            onPress={() => setActivePicker('fontFamily')}
          />
          <SettingRow
            iconName="volume-2"
            iconColor="#10b981"
            iconBgColor="rgba(16, 185, 129, 0.12)"
            label={t('sound_effects_setting')}
            isLast
            rightElement={
              <Switch
                value={soundEnabled}
                onValueChange={handleToggleSound}
                thumbColor="#FFFFFF"
                trackColor={{ false: 'rgba(255, 255, 255, 0.15)', true: '#58cc02' }}
              />
            }
          />
        </SettingGroup>

        {/* ==================================================================== */}
        {/* GROUP 2: NOTIFICATIONS & REMINDERS (Duolingo-style Retention) */}
        {/* ==================================================================== */}
        <SettingGroup title={t('section_notifications')}>
          <SettingRow
            iconName="bell"
            iconColor="#f59e0b"
            iconBgColor="rgba(245, 158, 11, 0.12)"
            label={t('daily_reading_reminder')}
            isLast={!notifEnabled}
            rightElement={
              <Switch
                value={notifEnabled}
                onValueChange={handleToggleNotification}
                thumbColor="#FFFFFF"
                trackColor={{ false: 'rgba(255, 255, 255, 0.15)', true: '#d4af7a' }}
              />
            }
          />
          {notifEnabled ? (
            <SettingRow
              iconName="clock"
              iconColor="#38bdf8"
              iconBgColor="rgba(56, 189, 248, 0.12)"
              label={t('notification_time_label')}
              value={notifTime}
              onPress={() => setActivePicker('notifTime')}
              isLast
            />
          ) : null}
        </SettingGroup>

        {/* ==================================================================== */}
        {/* GROUP 3: LANGUAGE & TRANSLATION */}
        {/* ==================================================================== */}
        <SettingGroup title={t('section_lang_trans')}>
          <SettingRow
            iconName="globe"
            label={t('target_language')}
            value={`${currentTargetLang.flag} ${currentTargetLang.nativeLabel}`}
            onPress={() => setActivePicker('targetLang')}
          />
          <SettingRow
            iconName="layout"
            label={t('ui_language')}
            value={`${currentUILang.flag} ${currentUILang.nativeLabel}`}
            onPress={() => setActivePicker('uiLang')}
          />
          <SettingRow
            iconName="trash-2"
            iconColor="#ef4444"
            iconBgColor="rgba(239, 68, 68, 0.12)"
            label={t('clear_cache')}
            onPress={clearCache}
            danger
            isLast
          />
        </SettingGroup>

        {/* ==================================================================== */}
        {/* GROUP 3: GROWTH & COMMUNITY */}
        {/* ==================================================================== */}
        <SettingGroup title={t('section_growth_community')}>
          <SettingRow
            iconName="star"
            label={t('rate_app')}
            onPress={handleRateApp}
          />
          <SettingRow
            iconName="share-2"
            label={t('share_app')}
            onPress={handleShareApp}
            isLast
          />
        </SettingGroup>

        {/* ==================================================================== */}
        {/* GROUP 4: MONETIZATION & LEGAL */}
        {/* ==================================================================== */}
        <SettingGroup title={t('section_legal')}>
          {SUBSCRIPTIONS_ENABLED && !isPremium ? (
            <SettingRow
              iconName="award"
              label={t('remove_ads_upgrade')?.replace('👑', '')?.trim()}
              onPress={() => setPaywallVisible(true)}
            />
          ) : null}
          {SUBSCRIPTIONS_ENABLED ? (
            <SettingRow
              iconName="refresh-cw"
              iconColor="#818cf8"
              iconBgColor="rgba(129, 140, 248, 0.12)"
              label={restoringPurchases ? t('connecting') : t('restore_purchases')}
              onPress={handleRestorePurchases}
            />
          ) : null}
          <SettingRow
            iconName="shield"
            label={t('privacy_policy')}
            onPress={handleOpenPrivacy}
          />
          <SettingRow
            iconName="file-text"
            label={t('terms_of_service')}
            onPress={handleOpenTerms}
          />
          <SettingRow
            iconName="info"
            iconColor="#94a3b8"
            iconBgColor="rgba(148, 163, 184, 0.12)"
            label={t('version')}
            value="1.0.0"
            isLast={!user}
          />
        </SettingGroup>

        {/* ==================================================================== */}
        {/* GROUP 5: ACCOUNT ACTIONS (LOGOUT & DELETE) */}
        {/* ==================================================================== */}
        {user ? (
          <SettingGroup title={t('section_account')}>
            <SettingRow
              iconName="log-out"
              iconColor="#f59e0b"
              iconBgColor="rgba(245, 158, 11, 0.12)"
              label={t('logout_btn')}
              onPress={logout}
            />
            <SettingRow
              iconName="trash-2"
              iconColor="#ef4444"
              iconBgColor="rgba(239, 68, 68, 0.12)"
              label={t('delete_account_btn')}
              onPress={handleDeleteAccount}
              danger
              isLast
            />
          </SettingGroup>
        ) : null}

        {/* iOS Option Pickers Modals */}
        <IOSOptionPickerModal
          visible={activePicker === 'theme'}
          title={t('theme_mode')}
          options={themeOptions}
          selectedId={mode}
          onSelect={(id: ThemeMode) => setMode(id)}
          onClose={() => setActivePicker(null)}
        />

        <IOSOptionPickerModal
          visible={activePicker === 'fontSize'}
          title={t('font_size')}
          options={fontSizeOptions}
          selectedId={fontSize}
          onSelect={(id: FontSizeLevel) => {
            setFontSizeState(id);
            saveReaderSettings({ fontSize: id }).catch(() => { });
          }}
          onClose={() => setActivePicker(null)}
        />

        <IOSOptionPickerModal
          visible={activePicker === 'fontFamily'}
          title={t('font_family')}
          options={fontFamilyOptions}
          selectedId={fontFamily}
          onSelect={(id: FontFamilyChoice) => {
            setFontFamilyState(id);
            saveReaderSettings({ fontFamily: id }).catch(() => { });
          }}
          onClose={() => setActivePicker(null)}
        />

        <IOSOptionPickerModal
          visible={activePicker === 'targetLang'}
          title={t('target_language')}
          options={languageOptions}
          selectedId={targetLang}
          onSelect={(id: LanguageCode) => setTargetLang(id)}
          onClose={() => setActivePicker(null)}
        />

        <IOSOptionPickerModal
          visible={activePicker === 'uiLang'}
          title={t('ui_language')}
          options={languageOptions}
          selectedId={uiLang}
          onSelect={(id: LanguageCode) => setLanguage(id)}
          onClose={() => setActivePicker(null)}
        />

        <IOSOptionPickerModal
          visible={activePicker === 'notifTime'}
          title={t('notification_time_label')}
          options={notifTimeOptions}
          selectedId={notifTime}
          onSelect={(id: string) => handleSelectNotifTime(id)}
          onClose={() => setActivePicker(null)}
        />

        {/* Subscription Paywall Modal */}
        <SubscriptionPaywallModal
          visible={paywallVisible}
          onClose={() => setPaywallVisible(false)}
        />

        {/* Native In-App Legal Modal */}
        <LegalModal
          type={activeLegal}
          visible={activeLegal !== null}
          onClose={() => setActiveLegal(null)}
        />

        {/* Weekly League Leaderboard Modal */}
        <LeaderboardModal
          visible={leaderboardVisible}
          onClose={() => setLeaderboardVisible(false)}
          onOpenPaywall={() => {
            setLeaderboardVisible(false);
            setPaywallVisible(true);
          }}
        />

        {/* Reading Habit & Challenges Modal */}
        <ReadingChallengesModal
          visible={challengesVisible}
          onClose={() => setChallengesVisible(false)}
          onOpenPaywall={() => {
            setChallengesVisible(false);
            setPaywallVisible(true);
          }}
        />

        {/* Rewarded Video Ad Modal (+30 Energy) */}
        <RewardedVideoPlayerModal
          visible={rewardAdVisible}
          onClose={() => setRewardAdVisible(false)}
          onRewardEarned={async () => {
            const next = await refillEnergy(REWARD_AD_ENERGY);
            Alert.alert(
              t('rewarded_ad_completed'),
              `+${REWARD_AD_ENERGY} ⚡ ${t('energy_added_msg')} ${next} ⚡`
            );
          }}
          rewardTitle={t('rewarded_ad_sub')}
          rewardClaimText={t('rewarded_ad_claim_btn')}
          cancelWarning={t('rewarded_ad_cancel_desc')}
        />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: Spacing.xl,
  },
  pageTitle: {
    fontSize: FontSize.xxl,
    fontWeight: FontWeight.bold,
    marginBottom: Spacing.lg,
    letterSpacing: -0.5,
  },
  profileCard: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.lg,
    marginBottom: Spacing.xl,
  },
  profileTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarBadge: {
    width: 48,
    height: 48,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.md,
  },
  avatarLetter: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.bold,
  },
  profileMainInfo: {
    flex: 1,
  },
  profileName: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.bold,
    marginBottom: 2,
  },
  profileEmail: {
    fontSize: FontSize.xs,
  },
  planBadge: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  planBadgeText: {
    fontSize: 10,
    fontWeight: FontWeight.bold,
    letterSpacing: 0.5,
  },
  primaryPillBtn: {
    borderRadius: Radius.pill,
    paddingVertical: Spacing.md,
    alignItems: 'center',
    marginTop: Spacing.md,
  },
  primaryPillBtnText: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.bold,
  },
  usageBarSection: {
    marginTop: Spacing.md,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
  },
  usageLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: Spacing.xs,
  },
  usageTitle: {
    fontSize: FontSize.xs,
  },
  usageCount: {
    fontSize: FontSize.xs,
    fontWeight: FontWeight.bold,
  },
  progressTrack: {
    height: 6,
    borderRadius: Radius.pill,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: Radius.pill,
  },
  watchAdSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.sm,
    gap: 6,
  },
  watchAdSubText: {
    fontSize: FontSize.xs,
    fontWeight: FontWeight.bold,
  },
  syncRowWrap: {
    marginTop: Spacing.md,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
  },
  fullSyncBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: Radius.pill,
  },
  fullSyncBtnText: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.bold,
  },
  groupContainer: {
    marginBottom: Spacing.xl,
  },
  groupHeaderTitle: {
    fontSize: FontSize.xs,
    fontWeight: FontWeight.bold,
    letterSpacing: 1,
    marginBottom: Spacing.xs,
    marginLeft: Spacing.xs,
  },
  groupCard: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
  },
  settingLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
    marginRight: Spacing.sm,
  },
  iconBadge: {
    width: 32,
    height: 32,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.md,
    flexShrink: 0,
  },
  settingLabel: {
    flex: 1,
    fontSize: FontSize.sm,
    fontWeight: FontWeight.medium,
  },
  settingRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    flexShrink: 0,
  },
  settingValue: {
    fontSize: FontSize.xs,
    marginRight: Spacing.xs,
    maxWidth: 130,
  },
  pressed: {
    opacity: 0.7,
  },
});
