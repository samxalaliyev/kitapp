import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEYS = {
  fontSize: '@litera:reader-font-size',
  fontFamily: '@litera:reader-font-family',
  theme: '@litera:reader-theme',
  lineHeight: '@litera:reader-line-height',
  letterSpacing: '@litera:reader-letter-spacing',
  paragraphSpacing: '@litera:reader-paragraph-spacing',
  textAlign: '@litera:reader-text-align',
};

const LEGACY_KEYS = {
  fontSize: '@kitab-oxu:reader-font-size',
  fontFamily: '@kitab-oxu:reader-font-family',
  theme: '@kitab-oxu:reader-theme',
  lineHeight: '@kitab-oxu:reader-line-height',
  letterSpacing: '@kitab-oxu:reader-letter-spacing',
  paragraphSpacing: '@kitab-oxu:reader-paragraph-spacing',
  textAlign: '@kitab-oxu:reader-text-align',
};

export type FontSizeLevel = 'small' | 'normal' | 'large' | 'xlarge';
export type FontFamilyChoice =
  | 'sans'
  | 'serif'
  | 'literata'
  | 'garamond'
  | 'playfair'
  | 'cormorant'
  | 'baskerville';
export type ThemeChoice = 'paper' | 'sepia' | 'cream' | 'dark' | 'black';
export type TextAlignChoice = 'left' | 'justify';

export interface ReaderSettings {
  fontSize: FontSizeLevel;
  fontFamily: FontFamilyChoice;
  theme: ThemeChoice;
  lineHeight: number;       // 1.2 - 2.0
  letterSpacing: number;    // -1 .. 3 px
  paragraphSpacing: number; // 0 .. 24 px
  textAlign: TextAlignChoice;
}

export const FONT_SIZE_PX: Record<FontSizeLevel, number> = {
  small: 16,
  normal: 19,
  large: 22,
  xlarge: 25,
};

// 100% SIL Open Font License (OFL) bundled reading typefaces
export const FONT_FAMILY_NATIVE: Record<FontFamilyChoice, string> = {
  sans: 'PlusJakartaSans-Regular',
  serif: 'Lora-Regular',
  literata: 'Literata-Regular',
  garamond: 'EBGaramond-Regular',
  playfair: 'PlayfairDisplay-Regular',
  cormorant: 'CormorantGaramond-Medium',
  baskerville: 'LibreBaskerville-Regular',
};

export interface ReaderFontMeta {
  key: FontFamilyChoice;
  displayName: string;
  styleTag: string;
  isPremium: boolean;
}

export const READER_FONT_CATALOG: ReaderFontMeta[] = [
  { key: 'sans', displayName: 'Plus Jakarta', styleTag: 'Modern Sans', isPremium: false },
  { key: 'serif', displayName: 'Lora', styleTag: 'Warm Serif', isPremium: false },
  { key: 'literata', displayName: 'Literata', styleTag: 'E-Book Pro', isPremium: true },
  { key: 'garamond', displayName: 'EB Garamond', styleTag: 'Classic Print', isPremium: true },
  { key: 'playfair', displayName: 'Playfair', styleTag: 'Editorial', isPremium: true },
  { key: 'cormorant', displayName: 'Cormorant', styleTag: 'Royal Literary', isPremium: true },
  { key: 'baskerville', displayName: 'Baskerville', styleTag: 'Vintage Novel', isPremium: true },
];

export interface ThemeConfig {
  bg: string;
  text: string;
  panel: string;
}

export const THEMES: Record<ThemeChoice, ThemeConfig> = {
  paper: { bg: '#FFFFFF', text: '#18181B', panel: '#F4F4F5' },
  sepia: { bg: '#F5EFE6', text: '#4A3B32', panel: '#E8DEC6' },
  cream: { bg: '#FAF3E0', text: '#3E2C1C', panel: '#EFE6CF' },
  dark:  { bg: '#0d0f17', text: '#f8fafc', panel: '#151926' },
  black: { bg: '#000000', text: '#F4F4F5', panel: '#09090B' },
};

export const FONT_SIZE_LABELS: Record<FontSizeLevel, string> = {
  small: 'Kiçik (16px)',
  normal: 'Normal (19px)',
  large: 'Böyük (22px)',
  xlarge: 'Ən Böyük (25px)',
};

export const FONT_FAMILY_LABELS: Record<FontFamilyChoice, string> = {
  sans: 'Plus Jakarta Sans',
  serif: 'Lora (Klassik)',
  literata: 'Literata (E-Kitab)',
  garamond: 'EB Garamond',
  playfair: 'Playfair Display',
  cormorant: 'Cormorant',
  baskerville: 'Libre Baskerville',
};

export const THEME_LABELS: Record<ThemeChoice, string> = {
  paper: 'Kağız',
  sepia: 'Sepiya',
  cream: 'Krem',
  dark: 'Tünd',
  black: 'Qara',
};

export const TEXT_ALIGN_LABELS: Record<TextAlignChoice, string> = {
  left: 'Sol',
  justify: 'İki tərəfli',
};

const DEFAULTS: ReaderSettings = {
  fontSize: 'normal',
  fontFamily: 'sans',
  theme: 'dark',
  lineHeight: 1.6,
  letterSpacing: 0,
  paragraphSpacing: 14,
  textAlign: 'left',
};

async function getSettingWithFallback(key: string, legacyKey: string): Promise<string | null> {
  const val = await AsyncStorage.getItem(key);
  if (val !== null) return val;
  return AsyncStorage.getItem(legacyKey);
}

export async function getReaderSettings(): Promise<ReaderSettings> {
  try {
    const [
      savedFontSize,
      savedFontFamily,
      savedTheme,
      savedLineHeight,
      savedLetterSpacing,
      savedParaSpacing,
      savedTextAlign,
    ] = await Promise.all([
      getSettingWithFallback(KEYS.fontSize, LEGACY_KEYS.fontSize),
      getSettingWithFallback(KEYS.fontFamily, LEGACY_KEYS.fontFamily),
      getSettingWithFallback(KEYS.theme, LEGACY_KEYS.theme),
      getSettingWithFallback(KEYS.lineHeight, LEGACY_KEYS.lineHeight),
      getSettingWithFallback(KEYS.letterSpacing, LEGACY_KEYS.letterSpacing),
      getSettingWithFallback(KEYS.paragraphSpacing, LEGACY_KEYS.paragraphSpacing),
      getSettingWithFallback(KEYS.textAlign, LEGACY_KEYS.textAlign),
    ]);

    const legacyFontMap: Record<string, FontFamilyChoice> = {
      sofia: 'cormorant',
      outfit: 'literata',
      cabin: 'baskerville',
    };
    const normalizedFont: FontFamilyChoice =
      savedFontFamily && savedFontFamily in FONT_FAMILY_NATIVE
        ? (savedFontFamily as FontFamilyChoice)
        : savedFontFamily && legacyFontMap[savedFontFamily]
        ? legacyFontMap[savedFontFamily]
        : DEFAULTS.fontFamily;

    return {
      fontSize: (savedFontSize as FontSizeLevel) || DEFAULTS.fontSize,
      fontFamily: normalizedFont,
      theme: (savedTheme as ThemeChoice) || DEFAULTS.theme,
      lineHeight: savedLineHeight ? parseFloat(savedLineHeight) : DEFAULTS.lineHeight,
      letterSpacing: savedLetterSpacing ? parseFloat(savedLetterSpacing) : DEFAULTS.letterSpacing,
      paragraphSpacing: savedParaSpacing ? parseFloat(savedParaSpacing) : DEFAULTS.paragraphSpacing,
      textAlign: (savedTextAlign as TextAlignChoice) || DEFAULTS.textAlign,
    };
  } catch {
    return DEFAULTS;
  }
}

export async function saveReaderSettings(
  partial: Partial<ReaderSettings>,
): Promise<void> {
  try {
    const promises: Promise<void>[] = [];
    if (partial.fontSize !== undefined) {
      promises.push(AsyncStorage.setItem(KEYS.fontSize, partial.fontSize));
    }
    if (partial.fontFamily !== undefined) {
      promises.push(AsyncStorage.setItem(KEYS.fontFamily, partial.fontFamily));
    }
    if (partial.theme !== undefined) {
      promises.push(AsyncStorage.setItem(KEYS.theme, partial.theme));
    }
    if (partial.lineHeight !== undefined) {
      promises.push(AsyncStorage.setItem(KEYS.lineHeight, String(partial.lineHeight)));
    }
    if (partial.letterSpacing !== undefined) {
      promises.push(AsyncStorage.setItem(KEYS.letterSpacing, String(partial.letterSpacing)));
    }
    if (partial.paragraphSpacing !== undefined) {
      promises.push(AsyncStorage.setItem(KEYS.paragraphSpacing, String(partial.paragraphSpacing)));
    }
    if (partial.textAlign !== undefined) {
      promises.push(AsyncStorage.setItem(KEYS.textAlign, partial.textAlign));
    }
    await Promise.all(promises);
  } catch {
    // Ignore async storage write errors
  }
}
