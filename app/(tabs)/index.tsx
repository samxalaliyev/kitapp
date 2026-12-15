import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Dimensions,
  FlatList,
  InteractionManager,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter, useFocusEffect, useNavigation } from 'expo-router';
import { Feather } from '@expo/vector-icons';

import standardEbooksCatalog from '@/assets/data/standard_ebooks.json';
import { AdBannerContainer } from '@/components/AdBannerContainer';
import {
  AuthorAvatarView,
  AuthorBooksModal,
  POPULAR_AUTHORS,
  type AuthorItem,
} from '@/components/AuthorBooksModal';
import { BookCard } from '@/components/BookCard';
import { BookDetailModal } from '@/components/BookDetailModal';
import {
  LeaderboardModal,
  ReadingChallengesModal,
} from '@/components/gamification/LeaguesChallengesModal';
import { OutOfEnergyModal } from '@/components/OutOfEnergyModal';
import { SectionHeader } from '@/components/SectionHeader';
import { SubscriptionPaywallModal } from '@/components/SubscriptionPaywallModal';
import { useAuth } from '@/lib/auth/AuthContext';
import { getAllReadingProgress, getBook } from '@/lib/db';
import { FontSize, FontWeight, Radius, Spacing } from '@/lib/design';
import { getStreakInfo } from '@/lib/gamification/streaks';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { useAppTheme } from '@/lib/theme';
import type { ApiBook } from '@/types/book';

function getGreetingPrefix(lang: string): string {
  const hour = new Date().getHours();
  if (lang === 'tr') {
    if (hour < 6) return 'İyi geceler';
    if (hour < 12) return 'Günaydın';
    if (hour < 18) return 'Tünaydın';
    return 'İyi akşamlar';
  }
  if (lang === 'ru') {
    if (hour < 6) return 'Доброй ночи';
    if (hour < 12) return 'Доброе утро';
    if (hour < 18) return 'Добрый день';
    return 'Добрый вечер';
  }
  if (lang === 'es') {
    if (hour < 6) return 'Buenas noches';
    if (hour < 12) return 'Buenos días';
    if (hour < 18) return 'Buenas tardes';
    return 'Buenas noches';
  }
  if (lang === 'de') {
    if (hour < 6) return 'Gute Nacht';
    if (hour < 12) return 'Guten Morgen';
    if (hour < 18) return 'Guten Tag';
    return 'Guten Abend';
  }
  if (lang === 'fr') {
    if (hour < 6) return 'Bonne nuit';
    if (hour < 12) return 'Bonjour';
    if (hour < 18) return 'Bon après-midi';
    return 'Bonsoir';
  }
  if (lang === 'it') {
    if (hour < 6) return 'Buona notte';
    if (hour < 12) return 'Buongiorno';
    if (hour < 18) return 'Buon pomeriggio';
    return 'Buonasera';
  }
  if (lang === 'pt') {
    if (hour < 6) return 'Boa noite';
    if (hour < 12) return 'Bom dia';
    if (hour < 18) return 'Boa tarde';
    return 'Boa noite';
  }
  if (lang === 'pl') {
    if (hour < 6) return 'Dobrej nocy';
    if (hour < 12) return 'Dzień dobry';
    if (hour < 18) return 'Dzień dobry';
    return 'Dobry wieczór';
  }
  if (lang === 'cs') {
    if (hour < 6) return 'Dobrou noc';
    if (hour < 12) return 'Dobré ráno';
    if (hour < 18) return 'Dobrý den';
    return 'Dobrý večer';
  }
  if (lang === 'hu') {
    if (hour < 6) return 'Jó éjszakát';
    if (hour < 12) return 'Jó reggelt';
    if (hour < 18) return 'Jó napot';
    return 'Jó estét';
  }
  if (lang === 'uk') {
    if (hour < 6) return 'Доброї ночі';
    if (hour < 12) return 'Доброго ранку';
    if (hour < 18) return 'Доброго дня';
    return 'Доброго вечора';
  }
  if (lang === 'en') {
    if (hour < 6) return 'Good night';
    if (hour < 12) return 'Good morning';
    if (hour < 18) return 'Good afternoon';
    return 'Good evening';
  }
  if (hour < 6) return 'Gecəniz xeyir';
  if (hour < 12) return 'Sabahınız xeyir';
  if (hour < 18) return 'Günortanız xeyir';
  return 'Axşamınız xeyir';
}

const catalog = (standardEbooksCatalog as ApiBook[]) ?? [];

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SEARCH_GRID_GAP = Spacing.md;
const SEARCH_COLUMN_WIDTH = Math.min(148, Math.floor((SCREEN_WIDTH - 56) / 2));
const SEARCH_COVER_HEIGHT = Math.round(SEARCH_COLUMN_WIDTH * 1.42);
const SEARCH_PADDING_H = Math.floor((SCREEN_WIDTH - (SEARCH_COLUMN_WIDTH * 2 + SEARCH_GRID_GAP)) / 2);

// 1. 🌟 World Masterpieces (Hand-curated top 18 absolute world classics)
const MASTERPIECE_IDS = [
  'jane-austen_pride-and-prejudice',
  'fyodor-dostoevsky_crime-and-punishment',
  'f-scott-fitzgerald_the-great-gatsby',
  'oscar-wilde_the-picture-of-dorian-gray',
  'arthur-conan-doyle_the-adventures-of-sherlock-holmes',
  'leo-tolstoy_anna-karenina',
  'alexandre-dumas_the-count-of-monte-cristo',
  'bram-stoker_dracula',
  'mary-shelley_frankenstein',
  'charlotte-bronte_jane-eyre',
  'emily-bronte_wuthering-heights',
  'h-g-wells_the-time-machine',
  'marcus-aurelius_meditations',
  'sun-tzu_the-art-of-war',
  'mark-twain_the-adventures-of-tom-sawyer',
  'herman-melville_moby-dick',
  'charles-dickens_great-expectations',
  'louisa-may-alcott_little-women',
];
const MASTERPIECE_BOOKS = MASTERPIECE_IDS.map((id) =>
  catalog.find((b) => b.id.includes(id) || b.id === id),
).filter(Boolean) as ApiBook[];

// 2. 🇷🇺 Russian Literature Classics
const RUSSIAN_AUTHORS = [
  'leo-tolstoy',
  'fyodor-dostoevsky',
  'anton-chekhov',
  'ivan-turgenev',
  'nikolai-gogol',
  'alexander-pushkin',
  'maxim-gorky',
];
const RUSSIAN_BOOKS = catalog.filter((b) =>
  RUSSIAN_AUTHORS.some((a) => b.id.includes(a)),
);

// 3. 🇬🇧 English Literature Classics
const ENGLISH_AUTHORS = [
  'jane-austen',
  'charles-dickens',
  'arthur-conan-doyle',
  'oscar-wilde',
  'william-shakespeare',
  'h-g-wells',
  'mary-shelley',
  'bram-stoker',
  'charlotte-bronte',
  'emily-bronte',
  'george-orwell',
  'virginia-woolf',
  'rudyard-kipling',
  'lewis-carroll',
  'robert-louis-stevenson',
  'jonathan-swift',
  'daniel-defoe',
  'george-eliot',
  'thomas-hardy',
];
const ENGLISH_BOOKS = catalog.filter((b) =>
  ENGLISH_AUTHORS.some((a) => b.id.includes(a)),
);

// 4. 🇫🇷 French Literature Classics
const FRENCH_AUTHORS = [
  'victor-hugo',
  'alexandre-dumas',
  'gustave-flaubert',
  'jules-verne',
  'marcel-proust',
  'emile-zola',
  'guy-de-maupassant',
  'honore-de-balzac',
  'voltaire',
  'stendhal',
];
const FRENCH_BOOKS = catalog.filter((b) =>
  FRENCH_AUTHORS.some((a) => b.id.includes(a)),
);

// 5. 🇺🇸 American Literature Classics
const AMERICAN_AUTHORS = [
  'mark-twain',
  'edgar-allan-poe',
  'f-scott-fitzgerald',
  'herman-melville',
  'jack-london',
  'nathaniel-hawthorne',
  'louisa-may-alcott',
  'henry-james',
  'walt-whitman',
  'edith-wharton',
  'stephen-crane',
  'ambrose-bierce',
  'w-e-b-du-bois',
];
const AMERICAN_BOOKS = catalog.filter((b) =>
  AMERICAN_AUTHORS.some((a) => b.id.includes(a)),
);

// 6. 🏛️ Philosophy & Wisdom
const PHILO_AUTHORS = [
  'marcus-aurelius',
  'friedrich-nietzsche',
  'plato',
  'aristotle',
  'seneca',
  'sun-tzu',
  'niccolo-machiavelli',
  'arthur-schopenhauer',
  'rene-descartes',
  'david-hume',
  'john-stuart-mill',
  'baruch-spinoza',
  'confucius',
  'laozi',
  'epictetus',
];
const PHILOSOPHY_BOOKS = catalog.filter(
  (b) =>
    PHILO_AUTHORS.some((a) => b.id.includes(a)) ||
    b.title.toLowerCase().includes('philosophy') ||
    b.title.toLowerCase().includes('meditations') ||
    b.title.toLowerCase().includes('ethics'),
);

// 7. 🔍 Mystery & Detective
const MYSTERY_AUTHORS = [
  'arthur-conan-doyle',
  'anna-katharine-green',
  'wilkie-collins',
  'edgar-allan-poe',
  'gaston-leroux',
  'maurice-leblanc',
  'chesterton',
  'bram-stoker',
  'mary-shelley',
];
const MYSTERY_BOOKS = catalog.filter(
  (b) =>
    MYSTERY_AUTHORS.some((a) => b.id.includes(a)) ||
    b.title.toLowerCase().includes('mystery') ||
    b.title.toLowerCase().includes('detective') ||
    b.title.toLowerCase().includes('hound'),
);

// 8. ❤️ Romance & Drama
const ROMANCE_AUTHORS = [
  'jane-austen',
  'charlotte-bronte',
  'emily-bronte',
  'edith-wharton',
  'e-m-forster',
  'gustave-flaubert',
  'leo-tolstoy',
  'thomas-hardy',
];
const ROMANCE_BOOKS = catalog.filter(
  (b) =>
    ROMANCE_AUTHORS.some((a) => b.id.includes(a)) ||
    b.title.toLowerCase().includes('pride') ||
    b.title.toLowerCase().includes('love') ||
    b.title.toLowerCase().includes('passion'),
);

export default function HomeScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const scrollRef = useRef<ScrollView>(null);
  const { colors } = useAppTheme();
  const { t, uiLang } = useLanguage();
  const { user, profile, displayName: authDisplayName, energy, isPremium, isAdmin } = useAuth();

  // Modal states for Energy & Paywall
  const [outOfEnergyVisible, setOutOfEnergyVisible] = useState(false);
  const [paywallVisible, setPaywallVisible] = useState(false);
  const [leaderboardVisible, setLeaderboardVisible] = useState(false);
  const [challengesVisible, setChallengesVisible] = useState(false);
  const [streakCount, setStreakCount] = useState(0);

  // Author Modal State
  const [selectedAuthor, setSelectedAuthor] = useState<AuthorItem | null>(null);

  // Real-time Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<ApiBook[]>([]);
  const [searchActive, setSearchActive] = useState(false);

  // Fast Clear Search
  const clearSearch = useCallback(() => {
    setSearchQuery('');
    setSearchActive(false);
    setSearchResults([]);
  }, []);

  // Home bottom tab navigation listener
  useEffect(() => {
    const unsubscribe = (navigation as any)?.addListener('tabPress', () => {
      clearSearch();
      setSelectedAuthor(null);
      scrollRef.current?.scrollTo({ y: 0, animated: true });
    });
    return unsubscribe;
  }, [navigation, clearSearch]);

  // Dynamic Greeting: logged-in user profile name strictly takes top priority over any guest name
  const greetingText = useMemo(() => {
    const prefix = getGreetingPrefix(uiLang);
    let displayName = '';
    if (user) {
      // Authenticated user: strictly use account name from profile or metadata or email
      displayName =
        (profile?.displayName && profile.displayName.trim()) ||
        (user.user_metadata as any)?.full_name ||
        (user.user_metadata as any)?.name ||
        (user.user_metadata as any)?.display_name ||
        (user.email ? user.email.split('@')[0] : '') ||
        '';
    } else {
      // Guest user: use guest name entered in onboarding
      displayName = authDisplayName || '';
    }

    if (displayName && displayName.trim()) {
      const capName =
        displayName.trim().charAt(0).toUpperCase() + displayName.trim().slice(1);
      return `${prefix}, ${capName}!`;
    }
    return `${prefix}!`;
  }, [authDisplayName, profile?.displayName, user, uiLang]);

  // Category Sections with localized titles and famous books
  const categoryList = useMemo(() => {
    return [
      { id: 'masterpieces', title: t('category_masterpieces'), data: MASTERPIECE_BOOKS },
      { id: 'russian', title: t('category_russian_lit'), data: RUSSIAN_BOOKS },
      { id: 'english', title: t('category_english_lit'), data: ENGLISH_BOOKS },
      { id: 'french', title: t('category_french_lit'), data: FRENCH_BOOKS },
      { id: 'american', title: t('category_american_lit'), data: AMERICAN_BOOKS },
      { id: 'philosophy', title: t('category_philosophy_wisdom'), data: PHILOSOPHY_BOOKS },
      { id: 'mystery', title: t('category_mystery_detective'), data: MYSTERY_BOOKS },
      { id: 'romance', title: t('category_romance_drama'), data: ROMANCE_BOOKS },
    ];
  }, [t]);

  const handleSearchTextChange = useCallback((text: string) => {
    setSearchQuery(text);
    const q = text.trim().toLowerCase();
    if (!q) {
      setSearchActive(false);
      setSearchResults([]);
      return;
    }

    setSearchActive(true);
    const matches = catalog
      .filter(
        (b) =>
          b.title.toLowerCase().includes(q) ||
          b.author.toLowerCase().includes(q) ||
          b.id.toLowerCase().includes(q),
      )
      .slice(0, 30);

    setSearchResults(matches);
  }, []);

  // Active Reading Progress
  const [currentlyReading, setCurrentlyReading] = useState<{
    id: string;
    title: string;
    author: string;
    coverUrl?: string;
    readingPercent: number;
  } | null>(null);

  const loadActiveReadingBook = useCallback(async () => {
    try {
      const progressList = await getAllReadingProgress();
      if (progressList.length === 0) {
        setCurrentlyReading(null);
        return;
      }
      const sorted = [...progressList].sort((a, b) => b.updatedAt - a.updatedAt);
      const latest = sorted[0];
      if (!latest) {
        setCurrentlyReading(null);
        return;
      }
      const local = await getBook(latest.bookId);
      const title = local?.title || 'Kitab #' + latest.bookId;
      const catalogBook = catalog.find((b) => b.id === latest.bookId);

      setCurrentlyReading({
        id: latest.bookId,
        title: catalogBook?.title || title,
        author: catalogBook?.author || '',
        coverUrl: catalogBook?.coverUrl,
        readingPercent: Math.min(100, Math.max(0, latest.percent || 1)),
      });
    } catch {
      setCurrentlyReading(null);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      const task = InteractionManager.runAfterInteractions(() => {
        loadActiveReadingBook();
        getStreakInfo()
          .then((info) => setStreakCount(info.streak))
          .catch(() => {});
      });
      return () => task.cancel();
    }, [loadActiveReadingBook]),
  );

  const [selectedBook, setSelectedBook] = useState<ApiBook | null>(null);

  const goToDetail = useCallback((book: ApiBook) => {
    setSelectedBook(book);
  }, []);

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        {/* Dynamic User Greeting Header & Energy Status */}
        <View style={styles.header}>
          <View style={styles.headerRow}>
            <View style={styles.headerTextWrap}>
              <Text style={[styles.greeting, { color: colors.text }]}>{greetingText}</Text>
              <Text style={[styles.subtitle, { color: colors.textMuted }]}>
                {t('home_header_subtitle')}
              </Text>
            </View>

            <View style={styles.headerRightActions}>
              <Pressable
                onPress={() => setLeaderboardVisible(true)}
                style={({ pressed }) => [
                  styles.leaguePill,
                  {
                    backgroundColor: colors.isDark ? 'rgba(212, 175, 122, 0.15)' : '#fef9c3',
                    borderColor: '#d4af7a',
                  },
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel={t('weekly_league')}
              >
                <Text style={styles.leagueIcon}>🏆</Text>
              </Pressable>

              <Pressable
                onPress={() => setChallengesVisible(true)}
                style={({ pressed }) => [
                  styles.streakPill,
                  {
                    backgroundColor: colors.isDark ? 'rgba(239, 68, 68, 0.15)' : '#fee2e2',
                    borderColor: '#ef4444',
                  },
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel={t('reading_streak_challenges')}
              >
                <Text style={styles.streakIcon}>🔥</Text>
                {streakCount > 0 && (
                  <Text
                    style={[
                      styles.streakValue,
                      { color: colors.isDark ? '#fca5a5' : '#dc2626' },
                    ]}
                  >
                    {streakCount}
                  </Text>
                )}
              </Pressable>

              <Pressable
                onPress={() => {
                  if (isPremium) {
                    Alert.alert(
                      isAdmin ? '👑 Litera Admin' : '👑 Litera PRO',
                      t('energy_modal_pro_unlimited') || 'Sizin enerji balansınız limitsizdir (⚡ ∞).',
                    );
                  } else {
                    setOutOfEnergyVisible(true);
                  }
                }}
                style={({ pressed }) => [
                  styles.energyPill,
                  {
                    backgroundColor: isPremium
                      ? (colors.isDark ? 'rgba(99, 102, 241, 0.15)' : '#e0e7ff')
                      : (colors.isDark ? 'rgba(245, 158, 11, 0.15)' : '#fef3c7'),
                    borderColor: isPremium ? '#818cf8' : '#f59e0b',
                  },
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Energy balance"
              >
                <Text style={styles.energyBolt}>⚡</Text>
                <Text
                  style={[
                    styles.energyValue,
                    { color: isPremium ? (colors.isDark ? '#a5b4fc' : '#4f46e5') : (colors.isDark ? '#fbbf24' : '#d97706') },
                  ]}
                >
                  {isAdmin ? 'ADMIN' : isPremium ? 'PRO' : energy}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>

        {/* Real-time Search Input Row */}
        <View style={styles.searchRow}>
          <View
            style={[
              styles.searchInputWrapper,
              {
                backgroundColor: colors.surface,
                borderColor: colors.surfaceBorder,
              },
            ]}
          >
            <Feather name="search" size={17} color={colors.primary} style={{ marginRight: 8 }} />
            <TextInput
              style={[styles.searchInput, { color: colors.text }]}
              placeholder={t('search_placeholder')}
              placeholderTextColor={colors.textSubtle}
              value={searchQuery}
              onChangeText={handleSearchTextChange}
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
            />
            {searchQuery.length > 0 ? (
              <Pressable onPress={clearSearch} style={styles.clearBtn} hitSlop={12}>
                <Feather name="x" size={16} color={colors.textMuted} />
              </Pressable>
            ) : null}
          </View>

          {searchActive ? (
            <Pressable onPress={clearSearch} style={styles.cancelBtn}>
              <Text style={[styles.cancelBtnText, { color: colors.primary }]}>
                {t('cancel_search')}
              </Text>
            </Pressable>
          ) : null}
        </View>

        {/* Search Results vs Normal Categorized Rows */}
        {searchActive ? (
          searchResults.length > 0 ? (
            <View style={styles.searchResultsSection}>
              <SectionHeader title={`${t('search_results')} (${searchResults.length})`} />
              <View style={styles.searchResultsGrid}>
                {searchResults.map((item) => (
                  <View key={'search-' + item.id} style={styles.gridItem}>
                    <BookCard
                      id={item.id}
                      title={item.title}
                      author={item.author}
                      coverUrl={item.coverUrl}
                      downloadCount={item.downloadCount}
                      variant="grid"
                      coverWidth={SEARCH_COLUMN_WIDTH}
                      coverHeight={SEARCH_COVER_HEIGHT}
                      onPress={() => goToDetail(item)}
                    />
                  </View>
                ))}
              </View>
            </View>
          ) : (
            <View style={styles.noResultsBox}>
              <Feather name="search" size={38} color={colors.primary} style={{ marginBottom: 12 }} />
              <Text style={[styles.noResultsTitle, { color: colors.text }]}>
                {t('no_results_found')}
              </Text>
              <Text style={[styles.noResultsSubtitle, { color: colors.textMuted }]}>
                "{searchQuery}"
              </Text>
            </View>
          )
        ) : (
          /* Netflix / Apple Books Style Shelves */
          <>
            {/* Continue Reading Hero Card (if available) */}
            {currentlyReading ? (
              <View style={styles.sectionPadding}>
                <SectionHeader title={t('continue_reading')} />
                <Pressable
                  style={({ pressed }) => [
                    styles.heroCard,
                    { backgroundColor: colors.surface, borderColor: colors.surfaceBorder },
                    pressed && styles.pressed,
                  ]}
                  onPress={() => router.push(('/book/' + currentlyReading.id) as any)}
                >
                  <BookCard
                    id={currentlyReading.id}
                    title={currentlyReading.title}
                    author={currentlyReading.author}
                    coverUrl={currentlyReading.coverUrl}
                    readingPercent={currentlyReading.readingPercent}
                    variant="vertical"
                    coverSize="sm"
                    onPress={() => router.push(('/book/' + currentlyReading.id) as any)}
                  />
                </Pressable>
              </View>
            ) : null}

            {/* SECTION: POPULAR AUTHORS CAROUSEL */}
            <View style={styles.authorsSection}>
              <View style={styles.sectionHeaderWrap}>
                <SectionHeader title={t('popular_authors')} />
              </View>
              <FlatList
                data={POPULAR_AUTHORS}
                keyExtractor={(item) => item.id}
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.authorsCarousel}
                initialNumToRender={5}
                maxToRenderPerBatch={5}
                windowSize={3}
                removeClippedSubviews={true}
                renderItem={({ item }) => (
                  <Pressable
                    style={({ pressed }) => [styles.authorCard, pressed && styles.pressed]}
                    onPress={() => setSelectedAuthor(item)}
                  >
                    <AuthorAvatarView author={item} size={64} />
                    <Text style={[styles.authorCardName, { color: colors.text }]} numberOfLines={2}>
                      {item.name}
                    </Text>
                  </Pressable>
                )}
              />
            </View>

            {/* Google Ad Banner */}
            <AdBannerContainer />

            {/* Netflix-style Horizontal Category Rows */}
            {categoryList.map((section) => (
              <View key={section.id} style={styles.categorySection}>
                <View style={styles.sectionHeaderWrap}>
                  <SectionHeader title={section.title} />
                </View>
                <FlatList
                  data={section.data.slice(0, 15)}
                  keyExtractor={(item) => section.id + '-' + item.id}
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.carousel}
                  initialNumToRender={4}
                  maxToRenderPerBatch={4}
                  windowSize={3}
                  removeClippedSubviews={true}
                  renderItem={({ item }) => (
                    <BookCard
                      id={item.id}
                      title={item.title}
                      author={item.author}
                      coverUrl={item.coverUrl}
                      downloadCount={item.downloadCount}
                      variant="horizontal"
                      coverSize="md"
                      onPress={() => goToDetail(item)}
                    />
                  )}
                />
              </View>
            ))}
          </>
        )}
      </ScrollView>

      {/* Book Detail Modal */}
      {selectedBook ? (
        <BookDetailModal
          book={selectedBook}
          visible={!!selectedBook}
          onClose={() => setSelectedBook(null)}
        />
      ) : null}

      {/* Author Works Modal */}
      <AuthorBooksModal
        author={selectedAuthor}
        visible={!!selectedAuthor}
        onClose={() => setSelectedAuthor(null)}
        onSelectBook={(book) => {
          setSelectedAuthor(null);
          setSelectedBook(book);
        }}
      />

      {/* Out of Energy Modal */}
      <OutOfEnergyModal
        visible={outOfEnergyVisible}
        onClose={() => setOutOfEnergyVisible(false)}
        onOpenPaywall={() => setPaywallVisible(true)}
      />

      {/* Subscription Paywall Modal */}
      <SubscriptionPaywallModal
        visible={paywallVisible}
        onClose={() => setPaywallVisible(false)}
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
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  leaguePill: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    borderWidth: 1.5,
  },
  leagueIcon: {
    fontSize: 15,
  },
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    borderWidth: 1.5,
    gap: 3,
  },
  streakIcon: {
    fontSize: 14,
  },
  streakValue: {
    fontSize: 12,
    fontWeight: FontWeight.bold,
  },
  scrollContent: {
    paddingBottom: 130,
    paddingTop: Spacing.xl,
  },
  header: {
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTextWrap: {
    flex: 1,
    paddingRight: Spacing.sm,
  },
  energyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    borderWidth: 1.5,
    gap: 4,
  },
  energyBolt: {
    fontSize: 14,
  },
  energyValue: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.bold,
  },
  greeting: {
    fontSize: 26,
    fontWeight: FontWeight.bold,
    letterSpacing: 0.3,
    marginBottom: 4,
  },
  subtitle: {
    fontSize: FontSize.xs,
    letterSpacing: 0.2,
    lineHeight: 18,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.xl,
    marginTop: Spacing.sm,
    marginBottom: Spacing.md,
    gap: Spacing.sm,
  },
  searchInputWrapper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    borderRadius: Radius.lg,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
  },
  searchInput: {
    flex: 1,
    height: '100%',
    fontSize: FontSize.sm,
  },
  clearBtn: {
    padding: Spacing.xs,
  },
  cancelBtn: {
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.xs,
  },
  cancelBtnText: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.bold,
  },
  searchResultsSection: {
    paddingHorizontal: SEARCH_PADDING_H,
    marginTop: Spacing.sm,
  },
  searchResultsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginTop: Spacing.sm,
  },
  gridItem: {
    width: SEARCH_COLUMN_WIDTH,
    marginBottom: Spacing.lg,
  },
  noResultsBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.xxl * 1.5,
    paddingHorizontal: Spacing.xl,
  },
  noResultsTitle: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.bold,
    marginBottom: Spacing.xs,
  },
  noResultsSubtitle: {
    fontSize: FontSize.sm,
    textAlign: 'center',
  },
  sectionPadding: {
    paddingHorizontal: Spacing.xl,
    marginTop: Spacing.sm,
  },
  heroCard: {
    borderRadius: Radius.xl,
    borderWidth: 1,
    padding: Spacing.sm,
    marginTop: Spacing.xs,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 3,
  },
  authorsSection: {
    marginTop: Spacing.md,
    marginBottom: Spacing.xs,
  },
  authorsCarousel: {
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.sm,
    gap: 16,
  },
  authorCard: {
    alignItems: 'center',
    width: 78,
  },
  authorCardName: {
    fontSize: 11,
    fontWeight: FontWeight.semibold,
    textAlign: 'center',
    lineHeight: 14,
    marginTop: 4,
  },
  categorySection: {
    marginTop: Spacing.lg,
  },
  sectionHeaderWrap: {
    paddingHorizontal: Spacing.xl,
    marginBottom: Spacing.xs,
  },
  carousel: {
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.xs,
    gap: Spacing.md,
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
});
