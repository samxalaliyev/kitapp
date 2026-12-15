import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import React from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import * as Speech from 'expo-speech';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

const MASCOT_READING = require('@/assets/images/mascot/mascot_reading.jpg');
const MASCOT_STORY = require('@/assets/images/mascot/mascot_story.jpg');

import { FullscreenAdModal } from "@/components/FullscreenAdModal";
import { QuoteStoryModal } from "@/components/QuoteStoryModal";
import { ReaderSettingsModal } from "@/components/reader/ReaderSettingsModal";
import { SubscriptionPaywallModal } from "@/components/SubscriptionPaywallModal";
import { OutOfEnergyModal } from "@/components/OutOfEnergyModal";
import { WordPopup } from "@/components/WordPopup";
import { isBookReady, prepareBookForReading } from "@/lib/book-service";
import { getBook, initDatabase, getReadingProgress, saveReadingProgress } from "@/lib/db";
import { FontSize, FontWeight, Radius, Spacing } from "@/lib/design";
import {
  parseEpubFile,
  type ParsedBookData,
  type ReaderPage,
  type ReaderParagraph,
  type ReaderWord,
} from "@/lib/reader/epub-parser";
import { useLanguage } from "@/lib/i18n/LanguageContext";
import {
  FONT_FAMILY_NATIVE,
  FONT_SIZE_PX,
  THEMES,
  getReaderSettings,
  saveReaderSettings,
  type FontFamilyChoice,
  type FontSizeLevel,
  type ReaderSettings,
  type ThemeConfig,
} from "@/lib/reader/settings";
import { listSavedWords } from "@/lib/vocabulary/store";
import { getOfflineDictEntry } from "@/lib/dictionary/offline-dict";
import { useAuth } from "@/lib/auth/AuthContext";
import { isPremiumMember } from "@/lib/permissions/rbac";
import { useAppTheme } from "@/lib/theme";
import type { ApiBook } from "@/types/book";
import { ENERGY_COSTS } from "@/lib/gamification/energy";
import { recordReadingDay } from "@/lib/gamification/streaks";
import { addXP } from "@/lib/gamification/leagues";
import { trackPageTurn } from "@/lib/monetization/interstitial-ads";

// Dedicated isolated pulsating glow for tutorial target only (ZERO overhead on all other words)
const TutorialPulsingHalo = React.memo(function TutorialPulsingHalo() {
  const pulseAnim = useSharedValue(1);

  useEffect(() => {
    pulseAnim.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 650, easing: Easing.inOut(Easing.ease) }),
        withTiming(0.35, { duration: 650, easing: Easing.inOut(Easing.ease) }),
      ),
      -1,
      true,
    );
  }, [pulseAnim]);

  const animatedGlowStyle = useAnimatedStyle(() => ({
    opacity: pulseAnim.value,
  }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.wordHighlightHalo,
        {
          backgroundColor: 'rgba(245, 158, 11, 0.28)',
          borderColor: '#f59e0b',
          borderWidth: 1.5,
          shadowColor: '#f59e0b',
          shadowOpacity: 0.9,
          left: -4,
          right: -4,
          borderRadius: 6,
        },
        animatedGlowStyle,
      ]}
    />
  );
});

// 1. Ultra-Fast Zero-Hook Pure Word Component (Instant 0ms mounting across pages)
interface WordItemProps {
  word: ReaderWord;
  theme: ThemeConfig;
  fontSize: number;
  fontFamily: string;
  computedLineHeight: number;
  isSelected: boolean;
  isSpoken: boolean;
  isActiveTapped?: boolean;
  isTutorialTarget?: boolean;
  onPress: () => void;
}

const WordItem = React.memo(
  function WordItem({
    word,
    theme,
    fontSize,
    fontFamily,
    computedLineHeight,
    isSelected,
    isSpoken,
    isActiveTapped,
    isTutorialTarget,
    onPress,
  }: WordItemProps) {
    const spaceGap = Math.max(3, Math.round(fontSize * 0.25));

    let haloBg: string | null = null;
    let haloLeft = -2;
    let haloRight = -2;
    let haloRadius = 4;

    if (isActiveTapped) {
      haloBg = 'rgba(212, 175, 122, 0.42)';
      haloLeft = -3;
      haloRight = -3;
      haloRadius = 5;
    } else if (isSelected) {
      haloBg = 'rgba(212, 175, 122, 0.42)';
      haloLeft = -2;
      haloRight = -spaceGap;
      haloRadius = 2;
    } else if (isSpoken) {
      haloBg = 'rgba(250, 204, 21, 0.38)';
      haloLeft = -2;
      haloRight = -2;
      haloRadius = 4;
    }

    return (
      <Pressable onPress={onPress} style={[styles.wordPressableWrap, { marginRight: spaceGap }]}>
        {isTutorialTarget ? (
          <TutorialPulsingHalo />
        ) : haloBg ? (
          <View
            pointerEvents="none"
            style={[
              styles.wordHighlightHalo,
              {
                backgroundColor: haloBg,
                left: haloLeft,
                right: haloRight,
                borderRadius: haloRadius,
              },
            ]}
          />
        ) : null}
        <Text
          style={[
            styles.wordText,
            {
              fontSize,
              fontFamily,
              color: theme.text,
              lineHeight: computedLineHeight,
            },
          ]}
        >
          {word.raw}
        </Text>
      </Pressable>
    );
  },
  (prev, next) => {
    return (
      prev.word.id === next.word.id &&
      prev.theme.text === next.theme.text &&
      prev.fontSize === next.fontSize &&
      prev.fontFamily === next.fontFamily &&
      prev.computedLineHeight === next.computedLineHeight &&
      prev.isSelected === next.isSelected &&
      prev.isSpoken === next.isSpoken &&
      prev.isActiveTapped === next.isActiveTapped &&
      prev.isTutorialTarget === next.isTutorialTarget
    );
  },
);

// 2. Fine-Grained Memoized Paragraph Component (Skips Untouched Paragraphs 100%)
interface ParagraphItemProps {
  para: ReaderParagraph;
  theme: ThemeConfig;
  fontFamily: string;
  fontSize: number;
  computedLineHeight: number;
  paragraphSpacing: number;
  textAlign: "left" | "justify";
  selectedWordIdsSet: Set<string>;
  activeSpokenWordId: string | null;
  activeTappedWordId: string | null;
  tutorialTargetWordId: string | null;
  onWordClick: (word: ReaderWord, paraWords: ReaderWord[], paragraphText: string) => void;
}

const ParagraphItem = React.memo(
  function ParagraphItem({
    para,
    theme,
    fontFamily,
    fontSize,
    computedLineHeight,
    paragraphSpacing,
    textAlign,
    selectedWordIdsSet,
    activeSpokenWordId,
    activeTappedWordId,
    tutorialTargetWordId,
    onWordClick,
  }: ParagraphItemProps) {
    return (
      <View
        style={[
          styles.paragraphBlock,
          {
            marginBottom: paragraphSpacing,
            justifyContent: textAlign === 'justify' ? 'space-between' : 'flex-start',
          },
        ]}
      >
        {para.words.map((word) => (
          <WordItem
            key={word.id}
            word={word}
            theme={theme}
            fontSize={fontSize}
            fontFamily={fontFamily}
            computedLineHeight={computedLineHeight}
            isSelected={selectedWordIdsSet.has(word.id)}
            isActiveTapped={activeTappedWordId === word.id}
            isSpoken={activeSpokenWordId === word.id}
            isTutorialTarget={tutorialTargetWordId === word.id}
            onPress={() => onWordClick(word, para.words, para.text)}
          />
        ))}
      </View>
    );
  },
  (prev, next) => {
    if (
      prev.para.id !== next.para.id ||
      prev.theme.text !== next.theme.text ||
      prev.fontSize !== next.fontSize ||
      prev.fontFamily !== next.fontFamily ||
      prev.computedLineHeight !== next.computedLineHeight ||
      prev.paragraphSpacing !== next.paragraphSpacing ||
      prev.textAlign !== next.textAlign ||
      prev.tutorialTargetWordId !== next.tutorialTargetWordId
    ) {
      return false;
    }

    // Fast check: Did any word in this paragraph change selection, speech, or tap state?
    const words = prev.para.words;
    for (let i = 0; i < words.length; i++) {
      const wId = words[i].id;
      const prevSel = prev.selectedWordIdsSet.has(wId);
      const nextSel = next.selectedWordIdsSet.has(wId);
      if (prevSel !== nextSel) return false;

      const prevSpk = prev.activeSpokenWordId === wId;
      const nextSpk = next.activeSpokenWordId === wId;
      if (prevSpk !== nextSpk) return false;

      const prevTap = prev.activeTappedWordId === wId;
      const nextTap = next.activeTappedWordId === wId;
      if (prevTap !== nextTap) return false;
    }

    return true;
  },
);

// 3. Memoized Page Item
interface PageItemProps {
  page: ReaderPage;
  pageWidth: number;
  theme: ThemeConfig;
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  paragraphSpacing: number;
  textAlign: "left" | "justify";
  selectedWordIdsSet: Set<string>;
  activeSpokenWordId: string | null;
  activeTappedWordId: string | null;
  tutorialTargetWordId: string | null;
  onWordClick: (word: ReaderWord, paraWords: ReaderWord[], paragraphText: string) => void;
}

const PageItem = React.memo(
  function PageItem({
    page,
    pageWidth,
    theme,
    fontFamily,
    fontSize,
    lineHeight,
    paragraphSpacing,
    textAlign,
    selectedWordIdsSet,
    activeSpokenWordId,
    activeTappedWordId,
    tutorialTargetWordId,
    onWordClick,
  }: PageItemProps) {
    const computedLineHeight = Math.round(fontSize * lineHeight);

    return (
      <View style={[styles.pageWrapper, { width: pageWidth, backgroundColor: theme.bg }]}>
        <ScrollView
          style={styles.pageScrollView}
          contentContainerStyle={styles.pageInnerContainer}
          showsVerticalScrollIndicator={false}
          bounces={false}
          nestedScrollEnabled={true}
        >
          {/* Chapter Title */}
          {page.chapterTitle ? (
            <Text style={[styles.chapterHeading, { color: theme.text, fontFamily }]}>
              {page.chapterTitle}
            </Text>
          ) : null}

          {/* Flowing Paragraphs */}
          <View style={styles.paragraphsFlow}>
            {page.paragraphs.map((para) => (
              <ParagraphItem
                key={para.id}
                para={para}
                theme={theme}
                fontFamily={fontFamily}
                fontSize={fontSize}
                computedLineHeight={computedLineHeight}
                paragraphSpacing={paragraphSpacing}
                textAlign={textAlign}
                selectedWordIdsSet={selectedWordIdsSet}
                activeSpokenWordId={activeSpokenWordId}
                activeTappedWordId={activeTappedWordId}
                tutorialTargetWordId={tutorialTargetWordId}
                onWordClick={onWordClick}
              />
            ))}
          </View>
        </ScrollView>
      </View>
    );
  },
  (prev, next) => {
    return (
      prev.page.id === next.page.id &&
      prev.pageWidth === next.pageWidth &&
      prev.theme.bg === next.theme.bg &&
      prev.theme.text === next.theme.text &&
      prev.fontSize === next.fontSize &&
      prev.fontFamily === next.fontFamily &&
      prev.lineHeight === next.lineHeight &&
      prev.paragraphSpacing === next.paragraphSpacing &&
      prev.textAlign === next.textAlign &&
      prev.selectedWordIdsSet === next.selectedWordIdsSet &&
      prev.activeSpokenWordId === next.activeSpokenWordId &&
      prev.activeTappedWordId === next.activeTappedWordId &&
      prev.tutorialTargetWordId === next.tutorialTargetWordId
    );
  },
);

export default function BookReaderScreen() {
  const { id, autoAudio } = useLocalSearchParams<{ id: string; autoAudio?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const { colors } = useAppTheme();
  const { t, targetLang } = useLanguage();
  const { role, subscriptionPlan, energy, consumeEnergy, openBookSession } = useAuth();
  const isPremium = isPremiumMember(role, subscriptionPlan);

  const [loading, setLoading] = useState(true);
  const [bookTitle, setBookTitle] = useState("Kitab");
  const [bookData, setBookData] = useState<ParsedBookData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [outOfEnergyVisible, setOutOfEnergyVisible] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  // Settings & Theme (Synchronized directly in state)
  const [settings, setSettings] = useState<ReaderSettings>({
    fontSize: "normal",
    fontFamily: "sans",
    theme: colors.isDark ? "black" : "paper",
    lineHeight: 1.6,
    letterSpacing: 0,
    paragraphSpacing: 14,
    textAlign: "left",
  });
  const [settingsVisible, setSettingsVisible] = useState(false);

  // Reader State
  const [currentPage, setCurrentPage] = useState(0);
  const currentPageRef = useRef(0);
  const initialPageRef = useRef(0);
  const lastRecordedPageRef = useRef(0);
  const flatListRef = useRef<FlatList<ReaderPage>>(null);

  const roleRef = useRef(role);
  const planRef = useRef(subscriptionPlan);
  const isPremiumRef = useRef(isPremium);

  useEffect(() => {
    roleRef.current = role;
    planRef.current = subscriptionPlan;
    isPremiumRef.current = isPremium;
  }, [role, subscriptionPlan, isPremium]);

  useEffect(() => {
    currentPageRef.current = currentPage;
  }, [currentPage]);

  // Centralized forward page advancement recorder for XP and monetization
  const recordPageAdvance = useCallback((newPageIndex: number) => {
    if (typeof newPageIndex !== 'number' || isNaN(newPageIndex) || newPageIndex < 0) return;
    if (newPageIndex <= lastRecordedPageRef.current) {
      lastRecordedPageRef.current = newPageIndex;
      return;
    }

    lastRecordedPageRef.current = newPageIndex;

    // Award gamification XP
    addXP(5, isPremiumRef.current).catch(() => {});

    // Reliable forward page turn tracking for monetization
    trackPageTurn(roleRef.current, planRef.current, () => {
      setFullscreenAdVisible(true);
    });
  }, []);

  // Vocabulary Popup
  const [popupWord, setPopupWord] = useState<string | null>(null);
  const [popupSentenceContext, setPopupSentenceContext] = useState<string | null>(null);
  const [activeTappedWordId, setActiveTappedWordId] = useState<string | null>(null);
  const [savedWordsCount, setSavedWordsCount] = useState(0);

  // Speech (Audio Highlighter)
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [activeSpokenWordId, setActiveSpokenWordId] = useState<string | null>(null);
  const speechIntervalRef = useRef<any>(null);

  // Story Selection Mode & State
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectModeType, setSelectModeType] = useState<'sentence' | 'word'>('sentence');
  const isSelectionModeRef = useRef(isSelectionMode);
  const selectModeTypeRef = useRef(selectModeType);

  useEffect(() => {
    isSelectionModeRef.current = isSelectionMode;
  }, [isSelectionMode]);

  useEffect(() => {
    selectModeTypeRef.current = selectModeType;
  }, [selectModeType]);

  const [selectedWordIds, setSelectedWordIds] = useState<string[]>([]);
  const selectedWordIdsSet = useMemo(() => new Set(selectedWordIds), [selectedWordIds]);
  const [storyVisible, setStoryVisible] = useState(false);

  // Monetization
  const [fullscreenAdVisible, setFullscreenAdVisible] = useState(false);
  const [paywallVisible, setPaywallVisible] = useState(false);

  // In-Reader Interactive Tutorial (Step 1 = Tap Word, Step 2 = Instagram Story)
  const [readerTutorialStep, setReaderTutorialStep] = useState<1 | 2 | null>(null);
  const pendingTutorialStep2Ref = useRef(false);
  const tutorialSeenRef = useRef(true);

  // Subtle, non-intrusive psychological nudge to share favorite quotes (48h cooldown, auto-hides in 7s)
  const [showStoryNudge, setShowStoryNudge] = useState(false);
  const pagesTurnedRef = useRef(0);
  const nudgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Target real in-text word for Step 1 Interactive Tutorial (from local offline dictionary for 0ms speed!)
  const tutorialTargetWordId = useMemo(() => {
    if (readerTutorialStep !== 1 || !bookData || !bookData.pages.length) return null;
    const curPage = bookData.pages[0];
    if (!curPage) return null;

    // 1. First choice: A clean word in the first paragraphs that has a bundled offline dictionary entry
    for (const para of curPage.paragraphs) {
      for (const w of para.words) {
        if (w.clean.length >= 3 && getOfflineDictEntry(w.clean)) {
          return w.id;
        }
      }
    }
    // 2. Second choice: A word with length >= 4
    for (const para of curPage.paragraphs) {
      for (const w of para.words) {
        if (w.clean.length >= 4) {
          return w.id;
        }
      }
    }
    // 3. Fallback to first available word
    return curPage.paragraphs[0]?.words[0]?.id || null;
  }, [readerTutorialStep, bookData]);

  // Tutorial Animations
  const tutorialPulse = useSharedValue(1);
  const storyBorderGlow = useSharedValue(1);

  useEffect(() => {
    if (readerTutorialStep === 1) {
      tutorialPulse.value = withRepeat(
        withSequence(
          withTiming(1.15, { duration: 750, easing: Easing.inOut(Easing.ease) }),
          withTiming(1, { duration: 750, easing: Easing.inOut(Easing.ease) }),
        ),
        -1,
        true,
      );
    } else if (readerTutorialStep === 2) {
      storyBorderGlow.value = withRepeat(
        withSequence(
          withTiming(1.12, { duration: 700, easing: Easing.inOut(Easing.ease) }),
          withTiming(1, { duration: 700, easing: Easing.inOut(Easing.ease) }),
        ),
        -1,
        true,
      );
    }
  }, [readerTutorialStep]);

  const storyGlowAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: storyBorderGlow.value }],
    opacity: storyBorderGlow.value > 1.04 ? 0.95 : 0.65,
  }));

  useEffect(() => {
    Promise.all([
      AsyncStorage.getItem('has_seen_reader_tut_v2'),
      AsyncStorage.getItem('has_seen_reader_tut_v1'),
    ]).then(([v2, v1]) => {
      if (!v2 && !v1) {
        tutorialSeenRef.current = false;
        setReaderTutorialStep(1);
      } else {
        tutorialSeenRef.current = true;
      }
    }).catch(() => {
      tutorialSeenRef.current = true;
    });
  }, []);

  const dismissTutorial = useCallback(async () => {
    pendingTutorialStep2Ref.current = false;
    tutorialSeenRef.current = true;
    setReaderTutorialStep(null);
    await Promise.all([
      AsyncStorage.setItem('has_seen_reader_tut_v2', 'true'),
      AsyncStorage.setItem('has_seen_reader_tut_v1', 'true'),
    ]).catch(() => {});
  }, []);

  const dismissStoryNudge = useCallback(() => {
    if (nudgeTimerRef.current) {
      clearTimeout(nudgeTimerRef.current);
      nudgeTimerRef.current = null;
    }
    setShowStoryNudge(false);
  }, []);

  // Trigger calm, occasional quote-share reminder after 3 natural page turns (48h cooldown)
  useEffect(() => {
    if (currentPage <= 0) return;
    pagesTurnedRef.current += 1;
    if (
      pagesTurnedRef.current !== 3 ||
      !tutorialSeenRef.current ||
      readerTutorialStep !== null ||
      popupWord ||
      settingsVisible ||
      storyVisible ||
      isSelectionMode
    ) {
      return;
    }

    const COOLDOWN_MS = 48 * 60 * 60 * 1000;
    AsyncStorage.getItem('litera_quote_nudge_last_shown')
      .then((raw) => {
        const lastMs = raw ? Number(raw) : 0;
        if (lastMs && Date.now() - lastMs < COOLDOWN_MS) return;
        AsyncStorage.setItem('litera_quote_nudge_last_shown', String(Date.now())).catch(() => {});
        setShowStoryNudge(true);
        nudgeTimerRef.current = setTimeout(() => {
          setShowStoryNudge(false);
          nudgeTimerRef.current = null;
        }, 7000);
      })
      .catch(() => {});
  }, [currentPage, readerTutorialStep, popupWord, settingsVisible, storyVisible, isSelectionMode]);

  useEffect(() => {
    return () => {
      if (nudgeTimerRef.current) {
        clearTimeout(nudgeTimerRef.current);
      }
    };
  }, []);

  // Load Settings & Saved words on mount
  useEffect(() => {
    getReaderSettings().then((s) => {
      let themeChoice = s.theme;
      if (colors.isDark && (themeChoice === "paper" || !themeChoice)) {
        themeChoice = "black";
      }
      setSettings({ ...s, theme: themeChoice });
    });
    listSavedWords(targetLang).then((list) => setSavedWordsCount(list.length)).catch(() => {});
  }, [colors.isDark, targetLang]);

  // Load & Parse EPUB Book
  useEffect(() => {
    let cancelled = false;

    async function loadBook() {
      if (!id) return;
      setLoading(true);
      setError(null);

      try {
        await initDatabase();
        const local = await getBook(id);
        const bookName = local?.title || "Kitab #" + id;
        setBookTitle(bookName);

        const ready = await isBookReady(id);
        let filePath = local?.epubFilePath;

        if (!ready || !filePath) {
          const apiBook: ApiBook = {
            id,
            title: bookName,
            author: "",
            epubUrl: "",
          };
          await prepareBookForReading(apiBook);
          const updated = await getBook(id);
          filePath = updated?.epubFilePath;
        }

        if (!filePath) {
          throw new Error(t('epub_load_error'));
        }

        const parsed = await parseEpubFile(filePath);
        if (cancelled) return;

        // Energy deduction for non-premium reading session (charged only once per book per day)
        if (!isPremium) {
          const hasEnergy = await openBookSession(id);
          if (!hasEnergy) {
            if (!cancelled) {
              setOutOfEnergyVisible(true);
              setLoading(false);
            }
            return;
          }
        }
        recordReadingDay().catch(() => {});

        // Restore saved reading progress if exists
        try {
          const progress = await getReadingProgress(id);
          if (progress && progress.lastLocation) {
            const savedPageIndex = parseInt(progress.lastLocation, 10);
            if (!isNaN(savedPageIndex) && savedPageIndex >= 0 && savedPageIndex < parsed.pages.length) {
              setCurrentPage(savedPageIndex);
              currentPageRef.current = savedPageIndex;
              initialPageRef.current = savedPageIndex;
              lastRecordedPageRef.current = savedPageIndex;
            }
          }
        } catch {
          // Ignore error reading progress
        }

        setBookData(parsed);
      } catch (err: any) {
        if (!cancelled) {
          setError(err?.message || t('book_read_error'));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadBook();
    return () => {
      cancelled = true;
      if (speechIntervalRef.current) clearInterval(speechIntervalRef.current);
      Speech.stop().catch(() => {});
    };
  }, [id, reloadKey]);

  // Debounced auto-save reading progress to SQLite (400ms debounce)
  const saveProgressTimerRef = useRef<any>(null);
  useEffect(() => {
    if (!bookData || !id || loading) return;
    if (saveProgressTimerRef.current) {
      clearTimeout(saveProgressTimerRef.current);
    }
    saveProgressTimerRef.current = setTimeout(() => {
      const total = bookData.pages.length || 1;
      const pct = Math.min(100, Math.max(0, Math.round(((currentPage + 1) / total) * 100)));
      saveReadingProgress(id, String(currentPage), pct).catch(() => {});
    }, 400);

    return () => {
      if (saveProgressTimerRef.current) {
        clearTimeout(saveProgressTimerRef.current);
      }
    };
  }, [currentPage, bookData, id, loading]);

  // Active theme & typography
  const activeTheme = THEMES[settings.theme] ?? THEMES.black;
  const activeFontFamily = FONT_FAMILY_NATIVE[settings.fontFamily] || FONT_FAMILY_NATIVE.sans;
  const activeFontSize = FONT_SIZE_PX[settings.fontSize] || FONT_SIZE_PX.normal;

  const stopSpeech = useCallback(() => {
    if (speechIntervalRef.current) clearInterval(speechIntervalRef.current);
    Speech.stop().catch(() => {});
    setIsSpeaking(false);
    setActiveSpokenWordId(null);
  }, []);

  const progressTrackWidthRef = useRef<number>(0);

  // Jump directly to a page without rendering artifacts or black void
  const jumpToPage = useCallback(
    (targetPage: number) => {
      if (!bookData || bookData.pages.length === 0) return;
      const clampedPage = Math.max(0, Math.min(bookData.pages.length - 1, targetPage));
      if (clampedPage === currentPageRef.current) return;

      currentPageRef.current = clampedPage;
      setCurrentPage(clampedPage);
      recordPageAdvance(clampedPage);
      if (isSpeaking) {
        stopSpeech();
      }

      const offset = clampedPage * windowWidth;
      // Immediate teleport without scrolling through empty virtualized space
      try {
        flatListRef.current?.scrollToOffset({ offset, animated: false });
        flatListRef.current?.scrollToIndex({ index: clampedPage, animated: false });
      } catch {
        flatListRef.current?.scrollToOffset({ offset, animated: false });
      }
    },
    [bookData, windowWidth, isSpeaking, stopSpeech, recordPageAdvance],
  );

  // Real-time horizontal paging scroll handler
  const handleScroll = useCallback(
    (e: any) => {
      const offsetX = e.nativeEvent.contentOffset.x;
      const width = windowWidth || 1;
      const pageIndex = Math.round(offsetX / width);
      if (pageIndex !== currentPageRef.current && pageIndex >= 0 && (!bookData || pageIndex < bookData.pages.length)) {
        currentPageRef.current = pageIndex;
        setCurrentPage(pageIndex);
        if (isSpeaking) {
          stopSpeech();
        }
      }
    },
    [windowWidth, isSpeaking, stopSpeech, bookData],
  );

  // Instant update the exact millisecond the user's finger leaves the screen
  const handleScrollEndDrag = useCallback(
    (e: any) => {
      const width = windowWidth || 1;
      const targetOffsetX = e.nativeEvent.targetContentOffset?.x;
      let targetIndex: number;

      if (typeof targetOffsetX === 'number') {
        targetIndex = Math.round(targetOffsetX / width);
      } else {
        const currentOffsetX = e.nativeEvent.contentOffset.x;
        const velocityX = e.nativeEvent.velocity?.x || 0;
        if (Math.abs(velocityX) > 0.1) {
          targetIndex = velocityX > 0
            ? Math.floor(currentOffsetX / width) + 1
            : Math.ceil(currentOffsetX / width) - 1;
        } else {
          targetIndex = Math.round(currentOffsetX / width);
        }
      }

      if (targetIndex >= 0 && (!bookData || targetIndex < bookData.pages.length)) {
        currentPageRef.current = targetIndex;
        setCurrentPage(targetIndex);
        recordPageAdvance(targetIndex);
        if (isSpeaking) {
          stopSpeech();
        }
      }
    },
    [windowWidth, isSpeaking, stopSpeech, bookData, recordPageAdvance],
  );

  // Momentum scroll end callback: ensures page landing is accurately tracked
  const handleMomentumScrollEnd = useCallback(
    (e: any) => {
      const width = windowWidth || 1;
      const offsetX = e.nativeEvent.contentOffset.x;
      const pageIndex = Math.round(offsetX / width);
      if (pageIndex >= 0 && (!bookData || pageIndex < bookData.pages.length)) {
        currentPageRef.current = pageIndex;
        setCurrentPage(pageIndex);
        recordPageAdvance(pageIndex);
        if (isSpeaking) {
          stopSpeech();
        }
      }
    },
    [windowWidth, isSpeaking, stopSpeech, bookData, recordPageAdvance],
  );

  // Native viewability callback: triggers the instant the new page is 40% visible
  const onViewableItemsChanged = useRef(({ viewableItems }: any) => {
    if (viewableItems && viewableItems.length > 0) {
      const firstVisible = viewableItems[0];
      if (firstVisible && typeof firstVisible.index === 'number') {
        const newIndex = firstVisible.index;
        currentPageRef.current = newIndex;
        setCurrentPage(newIndex);
        recordPageAdvance(newIndex);
      }
    }
  }).current;

  const viewabilityConfig = useRef({
    itemVisiblePercentThreshold: 40,
    waitForInteraction: false,
  }).current;

  const toggleSpeech = useCallback(() => {
    if (isSpeaking) {
      stopSpeech();
      return;
    }

    if (!bookData || !bookData.pages[currentPage]) return;
    const curPage = bookData.pages[currentPage];
    const pageWords: ReaderWord[] = curPage.paragraphs.flatMap((p) => p.words);
    if (pageWords.length === 0) return;

    const fullPageText = curPage.paragraphs.map((p) => p.text).join(". ");
    setIsSpeaking(true);

    let curWordIndex = 0;
    setActiveSpokenWordId(pageWords[0]?.id || null);

    if (speechIntervalRef.current) clearInterval(speechIntervalRef.current);
    speechIntervalRef.current = setInterval(() => {
      curWordIndex++;
      if (curWordIndex < pageWords.length) {
        setActiveSpokenWordId(pageWords[curWordIndex].id);
      } else {
        clearInterval(speechIntervalRef.current);
      }
    }, 440);

    Speech.speak(fullPageText, {
      language: "en-US",
      pitch: 1.0,
      rate: 0.80,
      onDone: () => {
        stopSpeech();
        if (currentPage + 1 < bookData.pages.length) {
          flatListRef.current?.scrollToIndex({
            index: currentPage + 1,
            animated: true,
          });
        }
      },
      onError: () => stopSpeech(),
      onStopped: () => stopSpeech(),
    });
  }, [isSpeaking, bookData, currentPage, stopSpeech]);

  // Audio feature is safely dormant for future speech overhaul
  useEffect(() => {
    // Dormant
  }, [autoAudio]);

  // Word Click / Selection
  const handleWordClick = useCallback(
    (word: ReaderWord, paraWords: ReaderWord[], paragraphText: string) => {
      if (isSelectionModeRef.current) {
        if (selectModeTypeRef.current === 'sentence') {
          // Find the exact sentence boundaries containing the clicked word
          const clickedIndex = paraWords.findIndex((w) => w.id === word.id);
          if (clickedIndex === -1) return;

          // Find start of sentence (search backward for sentence-ending punctuation)
          let startIdx = clickedIndex;
          while (startIdx > 0) {
            const prevWord = paraWords[startIdx - 1];
            if (/[.!?]["'”’)]?$/.test(prevWord.raw)) {
              break;
            }
            startIdx--;
          }

          // Find end of sentence (search forward for sentence-ending punctuation)
          let endIdx = clickedIndex;
          while (endIdx < paraWords.length - 1) {
            const curWord = paraWords[endIdx];
            if (/[.!?]["'”’)]?$/.test(curWord.raw)) {
              break;
            }
            endIdx++;
          }

          const sentenceWords = paraWords.slice(startIdx, endIdx + 1);
          const sentenceWordIds = sentenceWords.map((w) => w.id);

          setSelectedWordIds((prev) => {
            const allSelected = sentenceWordIds.every((id) => prev.includes(id));
            if (allSelected) {
              return prev.filter((id) => !sentenceWordIds.includes(id));
            } else {
              return Array.from(new Set([...prev, ...sentenceWordIds]));
            }
          });
        } else {
          // Individual word selection
          setSelectedWordIds((prev) => {
            if (prev.includes(word.id)) {
              return prev.filter((i) => i !== word.id);
            }
            return [...prev, word.id];
          });
        }
        return;
      }

      if (word.clean) {
        // Extract exact sentence containing the clicked word
        const clickedIndex = paraWords.findIndex((w) => w.id === word.id);
        let sentenceText = paragraphText;

        if (clickedIndex !== -1) {
          let startIdx = clickedIndex;
          while (startIdx > 0) {
            const prevWord = paraWords[startIdx - 1];
            if (/[.!?]["'”’)]?$/.test(prevWord.raw)) {
              break;
            }
            startIdx--;
          }

          let endIdx = clickedIndex;
          while (endIdx < paraWords.length - 1) {
            const curWord = paraWords[endIdx];
            if (/[.!?]["'”’)]?$/.test(curWord.raw)) {
              break;
            }
            endIdx++;
          }

          sentenceText = paraWords.slice(startIdx, endIdx + 1).map((w) => w.raw).join(" ");
        }

        setPopupWord(word.clean);
        setPopupSentenceContext(sentenceText);
        setActiveTappedWordId(word.id);
        setShowStoryNudge(false);
        // Never interrupt WordPopup with Step 2 — queue Step 2 until after the user closes the popup
        if (readerTutorialStep === 1) {
          pendingTutorialStep2Ref.current = true;
          setReaderTutorialStep(null);
        }
      }
    },
    [readerTutorialStep],
  );

  // Ordered Quote Text for Instagram Story
  const selectedQuoteText = useMemo(() => {
    if (!bookData || selectedWordIds.length === 0) return "";
    const curPage = bookData.pages[currentPage];
    if (!curPage) return "";

    const wordsInOrder: string[] = [];
    for (const p of curPage.paragraphs) {
      for (const w of p.words) {
        if (selectedWordIds.includes(w.id)) {
          wordsInOrder.push(w.raw);
        }
      }
    }
    return wordsInOrder.join(" ");
  }, [bookData, currentPage, selectedWordIds]);

  // Memoized render item for FlatList
  const renderItem = useCallback(
    ({ item }: { item: ReaderPage }) => (
      <PageItem
        page={item}
        pageWidth={windowWidth}
        theme={activeTheme}
        fontFamily={activeFontFamily}
        fontSize={activeFontSize}
        lineHeight={settings.lineHeight}
        paragraphSpacing={settings.paragraphSpacing}
        textAlign={settings.textAlign}
        selectedWordIdsSet={selectedWordIdsSet}
        activeSpokenWordId={activeSpokenWordId}
        activeTappedWordId={activeTappedWordId}
        tutorialTargetWordId={tutorialTargetWordId}
        onWordClick={handleWordClick}
      />
    ),
    [
      windowWidth,
      activeTheme,
      activeFontFamily,
      activeFontSize,
      settings.lineHeight,
      settings.paragraphSpacing,
      settings.textAlign,
      selectedWordIdsSet,
      activeSpokenWordId,
      activeTappedWordId,
      tutorialTargetWordId,
      handleWordClick,
    ],
  );

  const getItemLayout = useCallback(
    (_: any, index: number) => ({
      length: windowWidth,
      offset: windowWidth * index,
      index,
    }),
    [windowWidth],
  );

  const keyExtractor = useCallback((item: ReaderPage) => item.id, []);

  if (loading) {
    return (
      <View style={[styles.centerContainer, { backgroundColor: activeTheme.bg }]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={[styles.loadingText, { color: activeTheme.text }]}>
          {t('reading_loading')}
        </Text>
      </View>
    );
  }

  if (outOfEnergyVisible) {
    return (
      <View style={[styles.centerContainer, { backgroundColor: activeTheme.bg }]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <OutOfEnergyModal
          visible={outOfEnergyVisible}
          onClose={() => {
            setOutOfEnergyVisible(false);
            router.back();
          }}
          onOpenPaywall={() => {
            setOutOfEnergyVisible(false);
            setPaywallVisible(true);
          }}
          onEnergyRefilled={() => {
            setOutOfEnergyVisible(false);
            setReloadKey((prev) => prev + 1);
          }}
          requiredEnergy={ENERGY_COSTS.BOOK_READING_SESSION}
        />
      </View>
    );
  }

  if (error || !bookData || bookData.pages.length === 0) {
    return (
      <View style={[styles.centerContainer, { backgroundColor: activeTheme.bg }]}>
        <Text style={[styles.errorTitle, { color: colors.danger }]}>{t('error')}</Text>
        <Text style={[styles.errorSub, { color: activeTheme.text }]}>
          {error || t('empty_book_content')}
        </Text>
        <Pressable
          style={[styles.backErrorBtn, { backgroundColor: colors.primary }]}
          onPress={() => router.back()}
        >
          <Text style={styles.backErrorBtnText}>{t('cancel_search')}</Text>
        </Pressable>
      </View>
    );
  }

  const totalPages = bookData.pages.length;
  const progressPercent = Math.min(100, Math.max(1, Math.round(((currentPage + 1) / totalPages) * 100)));

  return (
    <View style={[styles.root, { backgroundColor: activeTheme.bg }]}>
      {/* Minimal Header */}
      <View style={[styles.header, { paddingTop: insets.top + 8, backgroundColor: activeTheme.bg }]}>
        {/* Back Button */}
        <Pressable
          style={({ pressed }) => [styles.headerBtn, pressed && styles.pressed]}
          onPress={() => {
            stopSpeech();
            router.back();
          }}
          hitSlop={12}
        >
          <Feather name="chevron-left" size={28} color={activeTheme.text} />
        </Pressable>

        {/* Reading Progress Indicator (Smooth, non-laggy visual progress) */}
        <View style={styles.progressContainer}>
          <View style={[styles.progressBarTrack, { backgroundColor: activeTheme.panel }]}>
            <View
              style={[
                styles.progressBarFill,
                { width: `${progressPercent}%`, backgroundColor: colors.primary },
              ]}
            />
          </View>
        </View>

        {/* Actions Row */}
        <View style={styles.headerActions}>
          {/* Reader Settings Modal Trigger (Aa) */}
          <Pressable
            style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
            onPress={() => {
              stopSpeech();
              setSettingsVisible(true);
            }}
            hitSlop={10}
          >
            <Text style={[styles.aaIconText, { color: activeTheme.text }]}>Aa</Text>
          </Pressable>

          {/* Vocabulary Badge Counter */}
          <Pressable
            style={({ pressed }) => [
              styles.vocabBadge,
              { backgroundColor: activeTheme.panel, borderColor: colors.surfaceBorder },
              pressed && styles.pressed,
            ]}
            onPress={() => {
              stopSpeech();
              router.push("/vocabulary");
            }}
            hitSlop={10}
          >
            <Feather name="bookmark" size={13} color={colors.primary} />
            <Text style={[styles.vocabBadgeCount, { color: activeTheme.text }]}>
              {savedWordsCount}
            </Text>
          </Pressable>

          {/* Story Selection Toggle Button with Shimmer Border Glow in Tutorial */}
          <View style={styles.storyBtnContainer}>
            {readerTutorialStep === 2 ? (
              <Animated.View style={[styles.storyBorderGlowHalo, storyGlowAnimatedStyle]} pointerEvents="none" />
            ) : null}
            <Pressable
              style={({ pressed }) => [
                styles.storyHeaderBtn,
                isSelectionMode ? { backgroundColor: '#f59e0b' } : { backgroundColor: colors.primary },
                readerTutorialStep === 2 && styles.storyHeaderBtnHighlight,
                pressed && styles.pressed,
              ]}
              onPress={() => {
                stopSpeech();
                if (readerTutorialStep) {
                  dismissTutorial();
                }
                setIsSelectionMode((prev) => !prev);
                if (isSelectionMode) {
                  setSelectedWordIds([]);
                }
              }}
              hitSlop={8}
            >
              <Feather name={isSelectionMode ? "check" : "camera"} size={13} color="#0d0f17" />
              <Text style={styles.storyHeaderBtnText}>
                {isSelectionMode ? (t('story_mode_finish_btn') || 'Bitir') : 'Story'}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>

      {/* Floating Story Selection Banner */}
      {isSelectionMode ? (
        <View style={styles.selectionBanner}>
          {/* Mode Switcher Pill (Cümlə vs Sözlər) */}
          <View style={styles.modeToggleRow}>
            <Pressable
              onPress={() => setSelectModeType('sentence')}
              style={[
                styles.modePillBtn,
                selectModeType === 'sentence' && styles.modePillBtnActive,
              ]}
            >
              <Text
                style={[
                  styles.modePillText,
                  selectModeType === 'sentence' && styles.modePillTextActive,
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {t('story_mode_sentence_select')}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setSelectModeType('word')}
              style={[
                styles.modePillBtn,
                selectModeType === 'word' && styles.modePillBtnActive,
              ]}
            >
              <Text
                style={[
                  styles.modePillText,
                  selectModeType === 'word' && styles.modePillTextActive,
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {t('story_mode_word_select')}
              </Text>
            </Pressable>
          </View>

          {/* Selection Actions */}
          <View style={styles.selectionRightActions}>
            {selectedWordIds.length > 0 ? (
              <>
                <Pressable
                  style={styles.clearSelectionBtn}
                  onPress={() => setSelectedWordIds([])}
                  hitSlop={8}
                >
                  <Text style={styles.clearSelectionText}>✕</Text>
                </Pressable>

                <Pressable
                  style={styles.storyConfirmBtn}
                  onPress={() => {
                    dismissTutorial();
                    setStoryVisible(true);
                  }}
                >
                  <Feather name="camera" size={12} color="#0d0f17" style={{ marginRight: 4 }} />
                  <Text style={styles.storyConfirmBtnText} numberOfLines={1} adjustsFontSizeToFit>
                    {t('story_mode_create_btn')} ({selectedWordIds.length})
                  </Text>
                </Pressable>
              </>
            ) : (
              <Text style={styles.selectionHintText} numberOfLines={1} adjustsFontSizeToFit>
                {selectModeType === 'sentence'
                  ? t('story_mode_tap_sentence_hint')
                  : t('story_mode_tap_words_hint')}
              </Text>
            )}
          </View>
        </View>
      ) : null}

      {/* Horizontal Paging Reader with High-Performance Virtualization & Real-Time Counter */}
      <FlatList
        ref={flatListRef}
        data={bookData.pages}
        keyExtractor={keyExtractor}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        onScroll={handleScroll}
        scrollEventThrottle={16}
        onScrollEndDrag={handleScrollEndDrag}
        onMomentumScrollEnd={handleMomentumScrollEnd}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={viewabilityConfig}
        initialNumToRender={3}
        maxToRenderPerBatch={3}
        windowSize={9}
        removeClippedSubviews={false}
        getItemLayout={getItemLayout}
        renderItem={renderItem}
        initialScrollIndex={initialPageRef.current > 0 ? initialPageRef.current : undefined}
        onScrollToIndexFailed={(info) => {
          flatListRef.current?.scrollToOffset({
            offset: info.index * windowWidth,
            animated: false,
          });
        }}
      />

      {/* Modern In-Reader Interactive Tutorial (never overlaps WordPopup or modals) */}
      {!popupWord && !settingsVisible && !storyVisible && !isSelectionMode && readerTutorialStep !== null ? (
        <View
          style={[
            styles.tutorialBanner,
            {
              backgroundColor: colors.isDark ? '#141824' : '#ffffff',
              borderColor: colors.isDark ? 'rgba(212, 175, 122, 0.35)' : 'rgba(212, 175, 122, 0.55)',
            },
          ]}
        >
          <View style={styles.tutorialHeaderRow}>
            <View style={styles.tutorialHeaderLeft}>
              <Image
                source={readerTutorialStep === 1 ? MASCOT_READING : MASCOT_STORY}
                style={[styles.tutorialMascotAvatar, { borderColor: '#d4af7a' }]}
              />
              <View>
                <View style={styles.tutorialStepDots}>
                  <View
                    style={[
                      styles.tutorialDot,
                      {
                        backgroundColor: readerTutorialStep === 1 ? '#d4af7a' : colors.surfaceBorder,
                        width: readerTutorialStep === 1 ? 18 : 6,
                      },
                    ]}
                  />
                  <View
                    style={[
                      styles.tutorialDot,
                      {
                        backgroundColor: readerTutorialStep === 2 ? '#d4af7a' : colors.surfaceBorder,
                        width: readerTutorialStep === 2 ? 18 : 6,
                      },
                    ]}
                  />
                </View>
                <Text style={[styles.tutorialStepLabel, { color: '#d4af7a' }]}>
                  {readerTutorialStep === 1 ? t('reader_tut_mascot_guide') : t('reader_tut_mascot_story')}
                </Text>
              </View>
            </View>
            <Pressable
              onPress={dismissTutorial}
              style={[
                styles.tutorialCloseBtn,
                { backgroundColor: colors.isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)' },
              ]}
              hitSlop={10}
            >
              <Feather name="x" size={14} color={colors.textMuted} />
            </Pressable>
          </View>

          <View style={styles.tutorialBody}>
            <Text style={[styles.tutorialTitle, { color: colors.text }]}>
              {readerTutorialStep === 1 ? t('reader_tut_tap_word_title') : t('reader_tut_story_title')}
            </Text>
            <Text style={[styles.tutorialDesc, { color: colors.textMuted }]}>
              {readerTutorialStep === 1 ? t('reader_tut_tap_word_desc') : t('reader_tut_story_desc')}
            </Text>
          </View>

          <View style={styles.tutorialActionsRow}>
            <Pressable
              onPress={dismissTutorial}
              style={({ pressed }) => [styles.tutorialSkipBtn, pressed && styles.pressed]}
            >
              <Text style={[styles.tutorialSkipText, { color: colors.textMuted }]}>
                {t('tutorial_skip')}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                if (readerTutorialStep === 1) {
                  setReaderTutorialStep(2);
                  AsyncStorage.setItem('has_seen_reader_tut_v2', 'true').catch(() => {});
                  tutorialSeenRef.current = true;
                } else {
                  dismissTutorial();
                }
              }}
              style={({ pressed }) => [
                styles.tutorialNextBtn,
                { backgroundColor: '#d4af7a' },
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.tutorialNextBtnText}>
                {readerTutorialStep === 1 ? t('tutorial_next') : (t('reader_tut_got_it') || 'Anladım')}
              </Text>
              <Feather name={readerTutorialStep === 1 ? 'arrow-right' : 'check'} size={13} color="#0d0f17" />
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Calm, Non-Intrusive Quote Story Nudge (separate from tutorial, 48h cooldown, auto-hides in 7s) */}
      {showStoryNudge && !popupWord && !settingsVisible && !storyVisible && !isSelectionMode && !readerTutorialStep ? (
        <View
          style={[
            styles.storyNudgePill,
            {
              bottom: insets.bottom + 54,
              backgroundColor: colors.isDark ? 'rgba(20, 24, 36, 0.96)' : 'rgba(255, 255, 255, 0.97)',
              borderColor: colors.isDark ? 'rgba(212, 175, 122, 0.35)' : 'rgba(212, 175, 122, 0.5)',
            },
          ]}
        >
          <Pressable
            onPress={() => {
              dismissStoryNudge();
              setIsSelectionMode(true);
              setSelectModeType('sentence');
              setSelectedWordIds([]);
            }}
            style={styles.storyNudgeContent}
          >
            <View style={styles.storyNudgeIconWrap}>
              <Feather name="feather" size={13} color="#d4af7a" />
            </View>
            <Text style={[styles.storyNudgeText, { color: colors.text }]} numberOfLines={2}>
              {t('reader_story_gentle_nudge')}
            </Text>
            <View style={styles.storyNudgeCta}>
              <Text style={styles.storyNudgeCtaText}>Story</Text>
            </View>
          </Pressable>
          <Pressable onPress={dismissStoryNudge} hitSlop={10} style={styles.storyNudgeDismiss}>
            <Feather name="x" size={13} color={colors.textMuted} />
          </Pressable>
        </View>
      ) : null}

      {/* Footer: Page Indicator & Non-intrusive Free Reader Sponsor Badge */}
      <View style={[styles.footer, { paddingBottom: insets.bottom + 8, backgroundColor: activeTheme.bg }]}>
        {!isPremium ? (
          <Pressable
            onPress={() => setPaywallVisible(true)}
            style={[
              styles.readerSponsorPill,
              {
                backgroundColor: colors.isDark
                  ? 'rgba(255, 255, 255, 0.05)'
                  : 'rgba(0, 0, 0, 0.04)',
                borderColor: colors.isDark
                  ? 'rgba(212, 175, 122, 0.22)'
                  : 'rgba(212, 175, 122, 0.35)',
              },
            ]}
            hitSlop={6}
          >
            <View style={styles.readerSponsorBadge}>
              <Text style={styles.readerSponsorBadgeText}>AD</Text>
            </View>
            <Text style={[styles.readerSponsorText, { color: activeTheme.text }]}>
              {t('remove_ads_upgrade')?.replace('👑', '')?.trim() || t('feature_no_ads')}
            </Text>
            <Feather name="chevron-right" size={11} color="#d4af7a" />
          </Pressable>
        ) : null}

        <Text style={[styles.pageIndicatorText, { color: activeTheme.text }]}>
          {currentPage + 1} {t('page_indicator_of')} {totalPages}
        </Text>
      </View>

      {/* Vocabulary Word Popup */}
      <WordPopup
        visible={Boolean(popupWord)}
        word={popupWord}
        sentenceContext={popupSentenceContext}
        onClose={() => {
          setPopupWord(null);
          setPopupSentenceContext(null);
          setActiveTappedWordId(null);
          listSavedWords(targetLang).then((list) => setSavedWordsCount(list.length)).catch(() => {});
          // Smoothly transition to Step 2 ONLY after WordPopup is closed, and persist immediately
          if (pendingTutorialStep2Ref.current) {
            pendingTutorialStep2Ref.current = false;
            tutorialSeenRef.current = true;
            AsyncStorage.setItem('has_seen_reader_tut_v2', 'true').catch(() => {});
            AsyncStorage.setItem('has_seen_reader_tut_v1', 'true').catch(() => {});
            setReaderTutorialStep(2);
          }
        }}
      />

      {/* Reader Settings Modal (Aa) with Instant In-Memory 0ms Sync */}
      <ReaderSettingsModal
        visible={settingsVisible}
        settings={settings}
        isPremium={isPremium}
        onClose={() => setSettingsVisible(false)}
        onUpdateSettings={(next) => setSettings(next)}
        onOpenPaywall={() => {
          setSettingsVisible(false);
          setPaywallVisible(true);
        }}
      />

      {/* Full 9:16 Instagram Story Modal (Pixel-Perfect Safe Areas) */}
      <QuoteStoryModal
        visible={storyVisible}
        quote={selectedQuoteText}
        bookTitle={bookTitle}
        bookAuthor={bookData?.author || ""}
        bookId={id || ""}
        onClose={() => {
          setStoryVisible(false);
          setIsSelectionMode(false);
          setSelectedWordIds([]);
        }}
      />

      {/* Monetization Ad Modals */}
      <FullscreenAdModal
        visible={fullscreenAdVisible}
        onClose={() => setFullscreenAdVisible(false)}
        onUpgradePremium={() => {
          setFullscreenAdVisible(false);
          setPaywallVisible(true);
        }}
      />

      {/* Subscription Paywall Modal */}
      <SubscriptionPaywallModal
        visible={paywallVisible}
        onClose={() => setPaywallVisible(false)}
      />

      {/* Out of Energy Modal (10 ⚡ per reading session) */}
      <OutOfEnergyModal
        visible={outOfEnergyVisible}
        onClose={() => {
          setOutOfEnergyVisible(false);
          router.back();
        }}
        onOpenPaywall={() => {
          setOutOfEnergyVisible(false);
          setPaywallVisible(true);
        }}
        onEnergyRefilled={() => {
          setOutOfEnergyVisible(false);
          setReloadKey((prev) => prev + 1);
        }}
        requiredEnergy={ENERGY_COSTS.BOOK_READING_SESSION}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  centerContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: Spacing.xl,
  },
  loadingText: {
    marginTop: Spacing.lg,
    fontSize: FontSize.md,
    fontWeight: FontWeight.medium,
  },
  errorTitle: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.bold,
    marginBottom: Spacing.xs,
  },
  errorSub: {
    fontSize: FontSize.sm,
    textAlign: "center",
    marginBottom: Spacing.lg,
    opacity: 0.8,
  },
  backErrorBtn: {
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.md,
    borderRadius: Radius.pill,
  },
  backErrorBtnText: {
    color: "#0d0f17",
    fontSize: FontSize.sm,
    fontWeight: FontWeight.bold,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.md,
    paddingBottom: 8,
    borderBottomWidth: 0.5,
    borderBottomColor: "rgba(255, 255, 255, 0.08)",
  },
  headerBtn: {
    padding: 4,
  },
  progressContainer: {
    flex: 1,
    marginHorizontal: Spacing.md,
    justifyContent: "center",
  },
  progressBarTrack: {
    height: 4,
    borderRadius: 2,
    overflow: "visible",
    position: "relative",
  },
  progressBarFill: {
    height: "100%",
    borderRadius: 2,
  },
  progressThumb: {
    position: "absolute",
    top: -4,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: "#ffffff",
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  aaIconText: {
    fontSize: 16,
    fontWeight: FontWeight.bold,
  },
  vocabBadge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: Radius.pill,
    borderWidth: 1,
    gap: 4,
  },
  vocabBadgeCount: {
    fontSize: 12,
    fontWeight: FontWeight.bold,
  },
  storyHeaderBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
    gap: 4,
    shadowColor: "#d4af7a",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 3,
  },
  storyHeaderBtnText: {
    color: "#0d0f17",
    fontSize: 12,
    fontWeight: FontWeight.bold,
  },
  selectionBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#191e2e",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(212, 175, 122, 0.25)",
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 6,
  },
  modeToggleRow: {
    flexDirection: "row",
    backgroundColor: "#0d0f17",
    borderRadius: Radius.pill,
    padding: 2,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.1)",
    flexShrink: 0,
  },
  modePillBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  modePillBtnActive: {
    backgroundColor: "#d4af7a",
  },
  modePillText: {
    color: "#94a3b8",
    fontSize: 10.5,
    fontWeight: FontWeight.bold,
  },
  modePillTextActive: {
    color: "#0d0f17",
  },
  selectionRightActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 0,
    justifyContent: "flex-end",
  },
  selectionHintText: {
    color: "#d4af7a",
    fontSize: 10.5,
    fontWeight: FontWeight.medium,
    textAlign: "right",
    flexShrink: 1,
  },
  clearSelectionBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "rgba(239, 68, 68, 0.15)",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  clearSelectionText: {
    color: "#ef4444",
    fontSize: 10,
    fontWeight: FontWeight.bold,
  },
  storyConfirmBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#d4af7a",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
    flexShrink: 0,
  },
  storyConfirmBtnText: {
    color: "#0d0f17",
    fontSize: 10.5,
    fontWeight: FontWeight.bold,
  },
  pageWrapper: {
    flex: 1,
  },
  pageScrollView: {
    flex: 1,
  },
  pageInnerContainer: {
    paddingHorizontal: 28,
    paddingTop: Spacing.xl,
    paddingBottom: Spacing.xxl,
    justifyContent: "flex-start",
  },
  chapterHeading: {
    fontSize: 22,
    fontWeight: "600",
    textAlign: "center",
    marginBottom: Spacing.xl,
    letterSpacing: 0.5,
  },
  paragraphsFlow: {
    flex: 1,
    justifyContent: "flex-start",
  },
  paragraphBlock: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
  },
  wordPressableWrap: {
    position: "relative",
    justifyContent: "center",
    alignItems: "center",
  },
  wordHighlightHalo: {
    position: "absolute",
    top: -1,
    bottom: -1,
    left: -2,
    right: -2,
    borderRadius: 4,
    shadowOffset: { width: 0, height: 0 },
    shadowRadius: 8,
    elevation: 3,
  },
  wordText: {
    includeFontPadding: false,
    textAlignVertical: "center",
  },
  footer: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 6,
  },
  readerSponsorPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
    borderWidth: 1,
    marginBottom: 6,
  },
  readerSponsorBadge: {
    backgroundColor: 'rgba(212, 175, 122, 0.25)',
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 4,
  },
  readerSponsorBadgeText: {
    color: '#d4af7a',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  readerSponsorText: {
    fontSize: 11,
    fontWeight: FontWeight.medium,
  },
  pageIndicatorText: {
    fontSize: 12.5,
    opacity: 0.65,
    fontWeight: FontWeight.medium,
    letterSpacing: 0.5,
  },
  storyHeaderBtnHighlight: {
    borderWidth: 2,
    borderColor: '#e1306c',
    shadowColor: '#e1306c',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 10,
    elevation: 8,
  },
  storyBtnContainer: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  storyBorderGlowHalo: {
    position: 'absolute',
    top: -3,
    left: -3,
    right: -3,
    bottom: -3,
    borderRadius: Radius.pill,
    borderWidth: 2,
    borderColor: '#e1306c',
    shadowColor: '#e1306c',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 1,
    shadowRadius: 8,
    elevation: 8,
  },
  tutorialBanner: {
    position: 'absolute',
    bottom: 36,
    left: Spacing.md,
    right: Spacing.md,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 16,
    borderRadius: 20,
    borderWidth: 1.5,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.5,
    shadowRadius: 16,
    elevation: 16,
    zIndex: 99,
  },
  tutorialHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  tutorialHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  tutorialCloseBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tutorialMascotAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: '#fbbf24',
  },
  mascotNameBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: Radius.pill,
  },
  mascotNameBadgeText: {
    color: '#0d0f17',
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  tutorialStepDots: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 3,
  },
  tutorialDot: {
    height: 5,
    borderRadius: 3,
  },
  tutorialStepLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  tutorialBody: {
    marginBottom: 14,
  },
  tutorialTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    marginBottom: 4,
    letterSpacing: -0.2,
  },
  tutorialDesc: {
    fontSize: 13,
    lineHeight: 19,
  },
  tutorialActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  tutorialSkipBtn: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: Radius.pill,
  },
  tutorialSkipText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  tutorialNextBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    paddingHorizontal: 18,
    borderRadius: Radius.pill,
  },
  tutorialNextBtnText: {
    color: '#0d0f17',
    fontSize: 13,
    fontWeight: '800',
  },
  storyNudgePill: {
    position: 'absolute',
    left: Spacing.md,
    right: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingLeft: 12,
    paddingRight: 10,
    borderRadius: Radius.pill,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
    elevation: 8,
    zIndex: 80,
  },
  storyNudgeContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  storyNudgeIconWrap: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(212, 175, 122, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  storyNudgeText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  storyNudgeCta: {
    backgroundColor: '#d4af7a',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
  },
  storyNudgeCtaText: {
    color: '#0d0f17',
    fontSize: 11,
    fontWeight: '800',
  },
  storyNudgeDismiss: {
    paddingLeft: 8,
    paddingVertical: 4,
  },
  pressed: {
    opacity: 0.7,
  },
});
