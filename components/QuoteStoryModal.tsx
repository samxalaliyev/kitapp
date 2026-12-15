import React, { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import ViewShot from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FontSize, FontWeight, Radius, Spacing } from '@/lib/design';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { SOCIAL_CONFIG } from '@/lib/social';
import { useAppTheme } from '@/lib/theme';

let RNShare: any = null;
let RNSocial: any = null;
try {
  const shareModule = require('react-native-share');
  RNShare = shareModule.default;
  RNSocial = shareModule.Social;
} catch (e) {
  // Platform does not support react-native-share in Expo Go, fallback used.
}

import { TranslationKey } from '@/lib/i18n/translations';

export interface QuoteStoryModalProps {
  visible: boolean;
  quote: string;
  bookTitle: string;
  bookAuthor: string;
  bookId: string;
  onClose: () => void;
}

type StoryLayoutVariant = 'classic' | 'editorial_framed' | 'left_bar';

interface Theme {
  id: string;
  nameKey: TranslationKey;
  colors: [string, string, string];
  cardBg: string;
  cardBorder: string;
  textColor: string;
  subTextColor: string;
  accent: string;
  quoteMarkColor: string;
  fontFamily: string;
  layout: StoryLayoutVariant;
}

const THEMES: Theme[] = [
  {
    id: 'obsidian_gold',
    nameKey: 'story_theme_obsidian_gold',
    colors: ['#090d16', '#111827', '#030712'],
    cardBg: 'rgba(255, 255, 255, 0.05)',
    cardBorder: 'rgba(212, 175, 122, 0.35)',
    textColor: '#f8fafc',
    subTextColor: '#d4af7a',
    accent: '#d4af7a',
    quoteMarkColor: '#d4af7a',
    fontFamily: 'Lora-Italic',
    layout: 'classic',
  },
  {
    id: 'vintage_editorial',
    nameKey: 'story_theme_vintage_editorial',
    colors: ['#FAF6EE', '#F3EBDC', '#EAE0CC'],
    cardBg: 'rgba(255, 252, 246, 0.85)',
    cardBorder: 'rgba(139, 108, 66, 0.45)',
    textColor: '#1E1A16',
    subTextColor: '#7A6245',
    accent: '#8B6C42',
    quoteMarkColor: '#B89566',
    fontFamily: 'PlayfairDisplay-Italic',
    layout: 'editorial_framed',
  },
  {
    id: 'minimalist_ink',
    nameKey: 'story_theme_minimalist_ink',
    colors: ['#050507', '#0C0D12', '#13151C'],
    cardBg: 'rgba(255, 255, 255, 0.03)',
    cardBorder: 'rgba(255, 255, 255, 0.12)',
    textColor: '#F9FAFB',
    subTextColor: '#A1A1AA',
    accent: '#D4AF7A',
    quoteMarkColor: '#D4AF7A',
    fontFamily: 'CormorantGaramond-Medium',
    layout: 'left_bar',
  },
  {
    id: 'midnight_aurora',
    nameKey: 'story_theme_midnight_aurora',
    colors: ['#071324', '#0E2A47', '#09182D'],
    cardBg: 'rgba(255, 255, 255, 0.07)',
    cardBorder: 'rgba(125, 211, 252, 0.30)',
    textColor: '#F0F9FF',
    subTextColor: '#7DD3FC',
    accent: '#38BDF8',
    quoteMarkColor: '#7DD3FC',
    fontFamily: 'Literata-Italic',
    layout: 'classic',
  },
  {
    id: 'sage_botanical',
    nameKey: 'story_theme_sage_botanical',
    colors: ['#EFF2EA', '#DFE6D6', '#CED8C2'],
    cardBg: 'rgba(255, 255, 255, 0.58)',
    cardBorder: 'rgba(54, 83, 62, 0.28)',
    textColor: '#1B2E22',
    subTextColor: '#43624D',
    accent: '#2F523B',
    quoteMarkColor: '#4D7358',
    fontFamily: 'EBGaramond-Regular',
    layout: 'editorial_framed',
  },
  {
    id: 'rose_linen',
    nameKey: 'story_theme_rose_linen',
    colors: ['#FDF2F5', '#F8E1E8', '#F0CBD7'],
    cardBg: 'rgba(255, 255, 255, 0.62)',
    cardBorder: 'rgba(159, 18, 57, 0.22)',
    textColor: '#3B0F21',
    subTextColor: '#881337',
    accent: '#9F1239',
    quoteMarkColor: '#BE123C',
    fontFamily: 'PlayfairDisplay-Regular',
    layout: 'left_bar',
  },
  {
    id: 'sunset_glow',
    nameKey: 'story_theme_sunset_glow',
    colors: ['#4c0519', '#881337', '#be123c'],
    cardBg: 'rgba(0, 0, 0, 0.2)',
    cardBorder: 'rgba(255, 255, 255, 0.25)',
    textColor: '#ffffff',
    subTextColor: '#fecdd3',
    accent: '#fb7185',
    quoteMarkColor: '#fecdd3',
    fontFamily: 'Lora-Regular',
    layout: 'classic',
  },
  {
    id: 'royal_velvet',
    nameKey: 'story_theme_royal_velvet',
    colors: ['#1e1b4b', '#312e81', '#4338ca'],
    cardBg: 'rgba(0, 0, 0, 0.25)',
    cardBorder: 'rgba(255, 255, 255, 0.25)',
    textColor: '#ffffff',
    subTextColor: '#c7d2fe',
    accent: '#818cf8',
    quoteMarkColor: '#c7d2fe',
    fontFamily: 'LibreBaskerville-Regular',
    layout: 'classic',
  },
  {
    id: 'emerald_forest',
    nameKey: 'story_theme_emerald_forest',
    colors: ['#022c22', '#064e3b', '#065f46'],
    cardBg: 'rgba(0, 0, 0, 0.22)',
    cardBorder: 'rgba(255, 255, 255, 0.22)',
    textColor: '#f0fdf4',
    subTextColor: '#a7f3d0',
    accent: '#34d399',
    quoteMarkColor: '#a7f3d0',
    fontFamily: 'Literata-Regular',
    layout: 'classic',
  },
  {
    id: 'warm_parchment',
    nameKey: 'story_theme_warm_parchment',
    colors: ['#fef3c7', '#fde68a', '#f59e0b'],
    cardBg: 'rgba(255, 255, 255, 0.45)',
    cardBorder: 'rgba(180, 83, 9, 0.25)',
    textColor: '#451a03',
    subTextColor: '#78350f',
    accent: '#b45309',
    quoteMarkColor: '#b45309',
    fontFamily: 'EBGaramond-Italic',
    layout: 'editorial_framed',
  },
];

// Exact 9:16 Instagram Story Canvas Dimensions
const STORY_CANVAS_WIDTH = 360;
const STORY_CANVAS_HEIGHT = 640;
const PREVIEW_SCALE = 0.52; // fits nicely on screen
const MAX_STORY_CHARS = 240;

export function QuoteStoryModal({
  visible,
  quote,
  bookTitle,
  bookAuthor,
  bookId,
  onClose,
}: QuoteStoryModalProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const { t } = useLanguage();
  const viewShotRef = useRef<any>(null);

  const [selectedTheme, setSelectedTheme] = useState<Theme>(THEMES[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Dynamic Typography & Clamping Calculation for 100% Stability
  const formattedQuote = useMemo(() => {
    let raw = (quote || '').trim();
    if (raw.length > MAX_STORY_CHARS) {
      raw = raw.slice(0, MAX_STORY_CHARS - 3).trim() + '...';
    }

    const len = raw.length;
    let fontSize = 16;
    let lineHeight = 24;

    if (len <= 75) {
      fontSize = 20;
      lineHeight = 29;
    } else if (len <= 140) {
      fontSize = 16.5;
      lineHeight = 24.5;
    } else if (len <= 195) {
      fontSize = 14;
      lineHeight = 21;
    } else {
      fontSize = 12.5;
      lineHeight = 18;
    }

    return { text: raw, fontSize, lineHeight };
  }, [quote]);

  const deepLink = SOCIAL_CONFIG.getBookUrl(bookId);

  async function capture(): Promise<string | null> {
    if (!viewShotRef.current?.capture) return null;
    try {
      return await viewShotRef.current.capture();
    } catch (e) {
      console.log('Capture error:', e);
      return null;
    }
  }

  async function onInstagram() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      // 1. Early check for Instagram installation
      if (Platform.OS === 'android' && RNShare?.isPackageInstalled) {
        try {
          const check = await RNShare.isPackageInstalled('com.instagram.android');
          if (check && check.isInstalled === false) {
            setError(t('story_modal_instagram_not_installed'));
            return;
          }
        } catch {}
      } else if (Platform.OS === 'ios') {
        try {
          const canOpen = await Linking.canOpenURL('instagram-stories://share');
          if (!canOpen) {
            const canOpenApp = await Linking.canOpenURL('instagram://');
            if (!canOpenApp) {
              setError(t('story_modal_instagram_not_installed'));
              return;
            }
          }
        } catch {}
      }

      // 2. High-speed Capture of the 9:16 Canvas
      const uri = await capture();
      if (!uri) {
        setError(t('story_modal_capture_error'));
        return;
      }

      const fileUri = uri.startsWith('file://') ? uri : 'file://' + uri;

      // 3. Direct Native Instagram Stories Share (no generic chooser fallback)
      if (RNShare && RNSocial && RNSocial.InstagramStories) {
        try {
          const appId = SOCIAL_CONFIG.FACEBOOK_APP_ID || '386123456789012';
          await RNShare.shareSingle({
            social: RNSocial.InstagramStories,
            appId,
            backgroundImage: fileUri,
            backgroundTopColor: selectedTheme.colors[0] || '#0d0f17',
            backgroundBottomColor: selectedTheme.colors[selectedTheme.colors.length - 1] || '#000000',
            attributionURL: deepLink,
          });
          return;
        } catch (igErr: any) {
          // User dismissed/cancelled sharing in Instagram
          if (
            igErr?.message === 'User did not share' ||
            igErr?.message?.includes('cancel') ||
            igErr?.message?.includes('dismiss')
          ) {
            return;
          }
          if (
            igErr?.message?.includes('not installed') ||
            igErr?.message?.includes('ActivityNotFoundException')
          ) {
            setError(t('story_modal_instagram_not_installed'));
            return;
          }
          console.log('Instagram story share error:', igErr);
          setError(t('story_modal_share_error'));
          return;
        }
      }

      setError(t('story_modal_instagram_not_installed'));
    } catch (err: any) {
      if (err?.message !== 'User did not share') {
        setError(t('story_modal_share_error'));
      }
    } finally {
      setBusy(false);
    }
  }

  async function onOtherShare() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const uri = await capture();
      if (!uri) {
        setError(t('story_modal_capture_error'));
        return;
      }

      const fileUri = uri.startsWith('file://') ? uri : 'file://' + uri;
      if (RNShare && typeof RNShare.open === 'function') {
        try {
          await RNShare.open({
            url: fileUri,
            type: 'image/png',
            title: t('story_modal_quote_share_title'),
            message: `“${quote.trim().slice(0, 140)}” — Litera\n${deepLink}`,
          });
          return;
        } catch (shareErr: any) {
          if (
            shareErr?.message === 'User did not share' ||
            shareErr?.message?.includes('cancel') ||
            shareErr?.message?.includes('dismiss')
          ) {
            return;
          }
        }
      }

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: 'image/png',
          UTI: 'public.png',
          dialogTitle: t('story_modal_quote_share_title'),
        });
      }
    } catch (err: any) {
      if (err?.message !== 'User did not share') {
        setError(t('story_modal_share_error'));
      }
    } finally {
      setBusy(false);
    }
  }

  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable style={styles.dismissOverlay} onPress={onClose} />

        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surface,
              borderColor: colors.surfaceBorder,
              paddingBottom: insets.bottom + Spacing.sm,
            },
          ]}
        >
          {/* Top Drag Handle */}
          <View style={styles.handleContainer}>
            <View style={[styles.handle, { backgroundColor: colors.surfaceBorder }]} />
          </View>

          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerTitleWrap}>
              <Text style={[styles.brandBadge, { color: colors.primary }]}>{t('story_modal_badge') || 'INSTAGRAM 9:16 STORY'}</Text>
              <Text style={[styles.title, { color: colors.text }]}>{t('story_modal_title') || 'Story Hazırla'}</Text>
            </View>

            <Pressable
              onPress={onClose}
              style={[
                styles.closeBtn,
                { backgroundColor: colors.isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.06)' },
              ]}
              hitSlop={12}
            >
              <Feather name="x" size={18} color={colors.text} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
            {/* Live 9:16 Story Canvas Preview */}
            <View style={styles.previewContainer}>
              <View
                style={[
                  styles.previewScaleWrap,
                  {
                    width: STORY_CANVAS_WIDTH * PREVIEW_SCALE,
                    height: STORY_CANVAS_HEIGHT * PREVIEW_SCALE,
                  },
                ]}
              >
                <ViewShot
                  ref={viewShotRef}
                  options={{ format: 'png', quality: 1.0, result: 'tmpfile' }}
                  style={[
                    styles.fullStoryCanvas,
                    {
                      transform: [
                        { scale: PREVIEW_SCALE },
                        { translateX: -STORY_CANVAS_WIDTH * (1 - PREVIEW_SCALE) },
                        { translateY: -STORY_CANVAS_HEIGHT * (1 - PREVIEW_SCALE) },
                      ],
                    },
                  ]}
                >
                  <LinearGradient
                    colors={selectedTheme.colors}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={styles.canvasGradient}
                  >
                    {/* Centered Safe-Zone Quote Card (Never Cropped by Instagram) */}
                    <View
                      style={[
                        styles.innerQuoteCard,
                        {
                          backgroundColor: selectedTheme.cardBg,
                          borderColor: selectedTheme.cardBorder,
                        },
                        selectedTheme.layout === 'editorial_framed' && {
                          borderRadius: 6,
                          borderWidth: 1.5,
                        },
                      ]}
                    >
                      {/* Brand Header */}
                      <View
                        style={[
                          styles.cardHeader,
                          selectedTheme.layout === 'editorial_framed' && { justifyContent: 'center' },
                        ]}
                      >
                        <Feather name="book-open" size={12} color={selectedTheme.accent} />
                        <Text style={[styles.cardBrandText, { color: selectedTheme.subTextColor }]}>
                          LITERA
                        </Text>
                      </View>

                      {/* Quote Body */}
                      <View
                        style={[
                          styles.quoteBody,
                          selectedTheme.layout === 'left_bar' && {
                            borderLeftWidth: 3,
                            borderLeftColor: selectedTheme.accent,
                            paddingLeft: 16,
                          },
                          selectedTheme.layout === 'editorial_framed' && {
                            alignItems: 'center',
                          },
                        ]}
                      >
                        {selectedTheme.layout !== 'left_bar' ? (
                          <Text
                            style={[
                              styles.quoteMark,
                              { color: selectedTheme.quoteMarkColor, fontFamily: selectedTheme.fontFamily },
                            ]}
                          >
                            “
                          </Text>
                        ) : null}
                        <Text
                          style={[
                            styles.quoteText,
                            {
                              color: selectedTheme.textColor,
                              fontSize: formattedQuote.fontSize,
                              lineHeight: formattedQuote.lineHeight,
                              fontFamily: selectedTheme.fontFamily,
                              textAlign: selectedTheme.layout === 'editorial_framed' ? 'center' : 'left',
                            },
                          ]}
                        >
                          {formattedQuote.text}
                        </Text>
                      </View>

                      {/* Card Footer */}
                      <View style={styles.cardFooter}>
                        <View style={styles.cardMeta}>
                          <Text
                            numberOfLines={1}
                            style={[styles.bookTitleText, { color: selectedTheme.textColor }]}
                          >
                            {bookTitle || 'Book'}
                          </Text>
                          {bookAuthor ? (
                            <Text
                              numberOfLines={1}
                              style={[styles.authorText, { color: selectedTheme.subTextColor }]}
                            >
                              {bookAuthor}
                            </Text>
                          ) : null}
                        </View>

                        <View style={[styles.sealBadge, { borderColor: selectedTheme.accent }]}>
                          <Text style={[styles.sealText, { color: selectedTheme.accent }]}>L</Text>
                        </View>
                      </View>
                    </View>
                  </LinearGradient>
                </ViewShot>
              </View>
            </View>

            {/* Theme Selector */}
            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>{t('story_modal_color_theme')}</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.themeScroll}
            >
              {THEMES.map((th) => {
                const active = th.id === selectedTheme.id;
                return (
                  <Pressable
                    key={th.id}
                    onPress={() => setSelectedTheme(th)}
                    style={({ pressed }) => [
                      styles.themeCard,
                      {
                        backgroundColor: colors.isDark ? '#12151f' : '#f8fafc',
                        borderColor: colors.surfaceBorder,
                      },
                      active && [styles.themeCardActive, { borderColor: colors.primary }],
                      pressed && styles.pressed,
                    ]}
                  >
                    <LinearGradient
                      colors={th.colors}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={styles.themeSwatch}
                    />
                    <Text
                      style={[
                        styles.themeLabel,
                        { color: colors.textMuted },
                        active && [styles.themeLabelActive, { color: colors.primary }],
                      ]}
                    >
                      {t(th.nameKey) || th.id}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {error ? <Text style={styles.errorBanner}>{error}</Text> : null}
          </ScrollView>

          {/* Action Buttons */}
          <View style={[styles.bottomActionRow, { backgroundColor: colors.surface, borderTopColor: colors.surfaceBorder }]}>
            <Pressable
              onPress={onInstagram}
              disabled={busy}
              style={({ pressed }) => [
                styles.igBtn,
                pressed && styles.pressed,
              ]}
            >
              {busy ? (
                <ActivityIndicator size="small" color="#0d0f17" />
              ) : (
                <>
                  <Feather name="camera" size={16} color="#0d0f17" style={{ marginRight: 6 }} />
                  <Text style={styles.igBtnText}>{t('story_modal_ig_btn') || 'Instagram Story'}</Text>
                </>
              )}
            </Pressable>

            <Pressable
              onPress={onOtherShare}
              disabled={busy}
              style={({ pressed }) => [
                styles.otherBtn,
                {
                  backgroundColor: colors.isDark ? '#191e2e' : '#e2e8f0',
                  borderColor: colors.surfaceBorder,
                },
                pressed && styles.pressed,
              ]}
            >
              <Feather name="share-2" size={16} color={colors.text} style={{ marginRight: 6 }} />
              <Text style={[styles.otherBtnText, { color: colors.text }]}>{t('story_modal_share_save') || 'Paylaş / Saxla'}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.85)',
    justifyContent: 'flex-end',
  },
  dismissOverlay: {
    flex: 1,
  },
  sheet: {
    backgroundColor: '#0d0f17',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderColor: 'rgba(212, 175, 122, 0.25)',
    maxHeight: '90%',
    paddingTop: Spacing.xs,
  },
  handleContainer: {
    alignItems: 'center',
    paddingVertical: 6,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.xl,
    paddingBottom: Spacing.xs,
  },
  headerTitleWrap: {
    gap: 2,
  },
  brandBadge: {
    color: '#d4af7a',
    fontSize: 9.5,
    fontWeight: FontWeight.bold,
    letterSpacing: 1.2,
  },
  title: {
    color: '#f8fafc',
    fontSize: FontSize.xl,
    fontWeight: FontWeight.bold,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.md,
  },
  previewContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: Spacing.sm,
  },
  previewScaleWrap: {
    borderRadius: Radius.lg,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.5,
    shadowRadius: 16,
    elevation: 12,
  },
  fullStoryCanvas: {
    width: STORY_CANVAS_WIDTH,
    height: STORY_CANVAS_HEIGHT,
  },
  canvasGradient: {
    flex: 1,
    paddingHorizontal: 25,
    paddingVertical: 70, // generous safe margins for Instagram UI
    justifyContent: 'center',
    alignItems: 'center',
  },
  innerQuoteCard: {
    width: '100%',
    minHeight: 280,
    maxHeight: 460,
    borderRadius: 24,
    borderWidth: 1.5,
    padding: 22,
    justifyContent: 'space-between',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  cardBrandText: {
    fontSize: 10,
    fontWeight: FontWeight.bold,
    letterSpacing: 1.5,
  },
  quoteBody: {
    paddingVertical: 14,
  },
  quoteMark: {
    fontSize: 36,
    lineHeight: 36,
    fontFamily: 'serif',
    marginBottom: -8,
  },
  quoteText: {
    fontFamily: 'serif',
    fontStyle: 'italic',
    letterSpacing: 0.2,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 12,
    borderTopWidth: 0.5,
    borderTopColor: 'rgba(255, 255, 255, 0.15)',
  },
  cardMeta: {
    flex: 1,
    marginRight: 8,
  },
  bookTitleText: {
    fontSize: 12,
    fontWeight: FontWeight.bold,
  },
  authorText: {
    fontSize: 10.5,
    marginTop: 2,
  },
  sealBadge: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sealText: {
    fontSize: 12,
    fontWeight: FontWeight.bold,
  },
  sectionLabel: {
    color: '#94a3b8',
    fontSize: 11,
    fontWeight: FontWeight.bold,
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginTop: Spacing.sm,
    marginBottom: Spacing.xs,
  },
  themeScroll: {
    gap: 10,
    paddingVertical: Spacing.xs,
  },
  themeCard: {
    alignItems: 'center',
    backgroundColor: '#12151f',
    borderRadius: Radius.md,
    padding: 8,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.06)',
    width: 80,
  },
  themeCardActive: {
    borderColor: '#d4af7a',
    borderWidth: 1.5,
    backgroundColor: 'rgba(212, 175, 122, 0.12)',
  },
  themeSwatch: {
    width: 36,
    height: 36,
    borderRadius: 18,
    marginBottom: 6,
  },
  themeLabel: {
    color: '#94a3b8',
    fontSize: 10,
    fontWeight: FontWeight.medium,
    textAlign: 'center',
  },
  themeLabelActive: {
    color: '#d4af7a',
    fontWeight: FontWeight.bold,
  },
  errorBanner: {
    color: '#ef4444',
    fontSize: FontSize.xs,
    textAlign: 'center',
    marginTop: Spacing.xs,
  },
  bottomActionRow: {
    flexDirection: 'row',
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
    backgroundColor: '#0d0f17',
    gap: 10,
  },
  igBtn: {
    flex: 1.2,
    backgroundColor: '#d4af7a',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: Radius.pill,
  },
  igBtnText: {
    color: '#0d0f17',
    fontSize: FontSize.xs,
    fontWeight: FontWeight.bold,
  },
  otherBtn: {
    flex: 1,
    backgroundColor: '#191e2e',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: Radius.pill,
  },
  otherBtnText: {
    color: '#f8fafc',
    fontSize: FontSize.xs,
    fontWeight: FontWeight.bold,
  },
  pressed: {
    opacity: 0.8,
    transform: [{ scale: 0.99 }],
  },
});
