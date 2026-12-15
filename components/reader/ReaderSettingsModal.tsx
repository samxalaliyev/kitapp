import React from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';

import { FontSize, FontWeight, Radius, Spacing } from '@/lib/design';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { useAppTheme } from '@/lib/theme';
import {
  THEMES,
  saveReaderSettings,
  FONT_FAMILY_NATIVE,
  READER_FONT_CATALOG,
  type FontSizeLevel,
  type ReaderFontMeta,
  type ReaderSettings,
  type TextAlignChoice,
  type ThemeChoice,
} from '@/lib/reader/settings';

export interface ReaderSettingsModalProps {
  visible: boolean;
  settings: ReaderSettings;
  isPremium?: boolean;
  onClose: () => void;
  onUpdateSettings: (newSettings: ReaderSettings) => void;
  onOpenPaywall?: () => void;
}

const SIZE_ORDER: FontSizeLevel[] = ['small', 'normal', 'large', 'xlarge'];

const THEME_ORDER: ThemeChoice[] = ['paper', 'sepia', 'cream', 'dark', 'black'];

export function ReaderSettingsModal({
  visible,
  settings,
  isPremium = false,
  onClose,
  onUpdateSettings,
  onOpenPaywall,
}: ReaderSettingsModalProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const { t } = useLanguage();

  if (!visible) return null;

  // Immediate in-memory update for 0ms lag + background persistence
  const update = (partial: Partial<ReaderSettings>) => {
    const next: ReaderSettings = { ...settings, ...partial };
    onUpdateSettings(next);
    saveReaderSettings(partial).catch(() => {});
  };

  const changeSizeStep = (delta: number) => {
    const currIdx = SIZE_ORDER.indexOf(settings.fontSize);
    const nextIdx = Math.min(SIZE_ORDER.length - 1, Math.max(0, currIdx + delta));
    const next = SIZE_ORDER[nextIdx];
    if (next && next !== settings.fontSize) {
      update({ fontSize: next });
    }
  };

  const handleFontSelect = (opt: ReaderFontMeta) => {
    if (opt.isPremium && !isPremium) {
      onOpenPaywall?.();
      return;
    }
    update({ fontFamily: opt.key });
  };

  const sizeLabelKey: Record<FontSizeLevel, any> = {
    small: 'size_small',
    normal: 'size_normal',
    large: 'size_large',
    xlarge: 'size_xlarge',
  };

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
              paddingBottom: insets.bottom + Spacing.lg,
            },
          ]}
        >
          {/* Top Drag Handle */}
          <View style={styles.handleContainer}>
            <View style={[styles.handle, { backgroundColor: colors.surfaceBorder }]} />
          </View>

          {/* Header */}
          <View style={[styles.headerRow, { borderBottomColor: colors.surfaceBorder }]}>
            <Text style={[styles.sheetTitle, { color: colors.text }]}>
              {t('reader_settings_title')}
            </Text>
            <Pressable
              onPress={onClose}
              hitSlop={12}
              style={({ pressed }) => [
                styles.closeBtn,
                { backgroundColor: colors.isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.06)' },
                pressed && styles.pressed,
              ]}
            >
              <Feather name="x" size={18} color={colors.text} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
            {/* 1. Theme Chips */}
            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
              {t('reader_label_theme')}
            </Text>
            <View style={styles.themeRow}>
              {THEME_ORDER.map((themeKey) => {
                const themeItem = THEMES[themeKey];
                const active = themeKey === settings.theme;
                return (
                  <Pressable
                    key={themeKey}
                    onPress={() => update({ theme: themeKey })}
                    style={({ pressed }) => [
                      styles.themeChip,
                      {
                        backgroundColor: themeItem.bg,
                        borderColor: active ? colors.primary : colors.surfaceBorder,
                        borderWidth: active ? 2.5 : 1,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text
                      style={[
                        styles.themeChipText,
                        { color: themeItem.text },
                        active && { fontWeight: FontWeight.bold },
                      ]}
                    >
                      Aa
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* 2. Font Size & Alignment Row */}
            <View style={styles.controlsTwoCol}>
              {/* Font Size Step Control */}
              <View style={styles.controlBox}>
                <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                  {t('reader_label_font_size')}
                </Text>
                <View style={[styles.stepperContainer, { backgroundColor: colors.bg, borderColor: colors.surfaceBorder }]}>
                  <Pressable
                    onPress={() => changeSizeStep(-1)}
                    disabled={settings.fontSize === 'small'}
                    style={({ pressed }) => [
                      styles.stepBtn,
                      { backgroundColor: colors.surface },
                      settings.fontSize === 'small' && styles.stepBtnDisabled,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.stepBtnText, { color: colors.text }]}>A-</Text>
                  </Pressable>

                  <Text style={[styles.sizeIndicatorText, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
                    {t(sizeLabelKey[settings.fontSize])}
                  </Text>

                  <Pressable
                    onPress={() => changeSizeStep(1)}
                    disabled={settings.fontSize === 'xlarge'}
                    style={({ pressed }) => [
                      styles.stepBtn,
                      { backgroundColor: colors.surface },
                      settings.fontSize === 'xlarge' && styles.stepBtnDisabled,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.stepBtnText, { color: colors.text }]}>A+</Text>
                  </Pressable>
                </View>
              </View>

              {/* Text Alignment */}
              <View style={styles.controlBox}>
                <Text style={[styles.sectionLabel, { color: colors.textMuted }]} numberOfLines={1} adjustsFontSizeToFit>
                  {t('reader_label_text_align')}
                </Text>
                <View style={[styles.alignToggleRow, { backgroundColor: colors.bg, borderColor: colors.surfaceBorder }]}>
                  {(['left', 'justify'] as TextAlignChoice[]).map((align) => {
                    const active = settings.textAlign === align;
                    return (
                      <Pressable
                        key={align}
                        onPress={() => update({ textAlign: align })}
                        style={({ pressed }) => [
                          styles.alignBtn,
                          {
                            backgroundColor: active ? colors.primary : 'transparent',
                          },
                          pressed && styles.pressed,
                        ]}
                      >
                        <Feather
                          name={align === 'left' ? 'align-left' : 'align-justify'}
                          size={15}
                          color={active ? '#0d0f17' : colors.text}
                        />
                        <Text
                          style={[
                            styles.alignBtnText,
                            { color: active ? '#0d0f17' : colors.textMuted },
                            active && styles.alignBtnTextActive,
                          ]}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                        >
                          {align === 'left' ? t('align_left') : t('align_justify')}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </View>

            {/* 3. Editorial Font Family Gallery */}
            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
              {t('reader_label_font_family')}
            </Text>
            <View style={styles.fontGrid}>
              {READER_FONT_CATALOG.map((opt) => {
                const active = opt.key === settings.fontFamily;
                const locked = opt.isPremium && !isPremium;
                return (
                  <Pressable
                    key={opt.key}
                    onPress={() => handleFontSelect(opt)}
                    style={({ pressed }) => [
                      styles.fontCard,
                      {
                        backgroundColor: colors.bg,
                        borderColor: active ? colors.primary : colors.surfaceBorder,
                      },
                      active && {
                        backgroundColor: colors.isDark ? 'rgba(212, 175, 122, 0.16)' : '#fef3c7',
                        borderWidth: 1.5,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={styles.fontCardTop}>
                      <Text
                        style={[
                          styles.fontSpecimen,
                          { fontFamily: FONT_FAMILY_NATIVE[opt.key], color: active ? colors.primary : colors.text },
                        ]}
                      >
                        Aa
                      </Text>
                      {locked ? (
                        <View style={styles.proPill}>
                          <Feather name="lock" size={9} color="#0d0f17" />
                          <Text style={styles.proPillText}>PRO</Text>
                        </View>
                      ) : active ? (
                        <View style={[styles.activeCheck, { backgroundColor: colors.primary }]}>
                          <Feather name="check" size={10} color="#0d0f17" />
                        </View>
                      ) : null}
                    </View>
                    <Text
                      style={[
                        styles.fontCardText,
                        { fontFamily: FONT_FAMILY_NATIVE[opt.key], color: active ? colors.primary : colors.text },
                      ]}
                      numberOfLines={1}
                    >
                      {opt.displayName}
                    </Text>
                    <Text style={[styles.fontStyleTag, { color: colors.textMuted }]} numberOfLines={1}>
                      {opt.styleTag}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'flex-end',
  },
  dismissOverlay: {
    flex: 1,
  },
  sheet: {
    backgroundColor: '#12151f',
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(212, 175, 122, 0.25)',
    maxHeight: '85%',
  },
  handleContainer: {
    alignItems: 'center',
    paddingVertical: 10,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.xl,
    paddingBottom: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  sheetTitle: {
    color: '#f8fafc',
    fontSize: FontSize.lg,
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
  content: {
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.xl,
  },
  sectionLabel: {
    color: '#94a3b8',
    fontSize: FontSize.xs,
    fontWeight: FontWeight.bold,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: Spacing.sm,
  },
  themeRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: Spacing.xl,
  },
  themeChip: {
    flex: 1,
    height: 48,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  themeChipText: {
    fontSize: 16,
  },
  controlsTwoCol: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: Spacing.xl,
  },
  controlBox: {
    flex: 1,
    minWidth: 0,
  },
  stepperContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#191e2e',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    padding: 3,
  },
  stepBtn: {
    width: 34,
    height: 34,
    borderRadius: Radius.sm,
    backgroundColor: '#22293e',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnDisabled: {
    opacity: 0.35,
  },
  stepBtnText: {
    color: '#f8fafc',
    fontSize: FontSize.sm,
    fontWeight: FontWeight.bold,
  },
  sizeIndicatorText: {
    color: '#f8fafc',
    fontSize: 11,
    fontWeight: FontWeight.medium,
    textAlign: 'center',
    flexShrink: 1,
    paddingHorizontal: 2,
  },
  alignToggleRow: {
    flexDirection: 'row',
    backgroundColor: '#191e2e',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    padding: 3,
    gap: 3,
  },
  alignBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 2,
    borderRadius: Radius.sm,
    gap: 3,
  },
  alignBtnActive: {
    backgroundColor: '#d4af7a',
  },
  alignBtnText: {
    color: '#94a3b8',
    fontSize: 10.5,
    fontWeight: FontWeight.medium,
  },
  alignBtnTextActive: {
    color: '#0d0f17',
    fontWeight: FontWeight.bold,
  },
  fontGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  fontCard: {
    width: '48%',
    paddingHorizontal: Spacing.md,
    paddingVertical: 11,
    borderRadius: Radius.md,
    borderWidth: 1,
    gap: 2,
  },
  fontCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  fontSpecimen: {
    fontSize: 21,
    lineHeight: 25,
  },
  proPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#d4af7a',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radius.pill,
  },
  proPillText: {
    color: '#0d0f17',
    fontSize: 9,
    fontWeight: FontWeight.extrabold,
    letterSpacing: 0.5,
  },
  activeCheck: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fontCardText: {
    fontSize: 13.5,
    lineHeight: 18,
  },
  fontStyleTag: {
    fontSize: 10.5,
  },
  pressed: {
    opacity: 0.75,
  },
});
