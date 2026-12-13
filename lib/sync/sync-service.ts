import { clearAllUserLocalData, getAllReadingProgress, getAllSavedBooks, saveReadingProgress, setSavedStatus } from '@/lib/db';
import {
  clearCurriculumProgressLocal,
  getAllUserProgress,
  saveUnitProgress,
} from '@/lib/curriculum/db';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { clearAllSavedWordsDb } from '@/lib/vocabulary/db';
import { listSavedWords, saveWord, deleteSavedWord, type SaveWordInput } from '@/lib/vocabulary/store';
import type { LevelId, UnitStatus, UserUnitProgress } from '@/types/curriculum';

export interface SyncResult {
  syncedBooks: number;
  syncedProgress: number;
  syncedVocabulary: number;
  syncedCurriculum?: number;
  error?: string;
}

import { resetUserXpLocal } from '@/lib/gamification/leagues';
import { resetVocabGameStatsLocal } from '@/lib/vocabulary/game-service';
import { resetStreakStatsLocal } from '@/lib/gamification/streaks';

/**
 * Purges all local user SQLite data, curriculum progress, XP, game stats, and streaks upon logout or account switch.
 */
export async function purgeUserLocalCache(): Promise<void> {
  try {
    await Promise.all([
      clearAllUserLocalData(),
      clearAllSavedWordsDb(),
      clearCurriculumProgressLocal(),
      resetUserXpLocal(),
      resetVocabGameStatsLocal(),
      resetStreakStatsLocal(),
    ]);
  } catch (err) {
    if (__DEV__) console.warn('[Sync] Failed to purge local user cache:', err);
  }
}

/**
 * Synchronizes a single completed/unlocked curriculum unit to Supabase immediately.
 */
export async function syncCurriculumUnitToCloud(userId: string, progress: UserUnitProgress): Promise<void> {
  if (!isSupabaseConfigured || !userId) return;
  try {
    await supabase.from('user_curriculum_progress').upsert(
      {
        user_id: userId,
        unit_id: progress.unitId,
        level_id: progress.levelId,
        status: progress.status,
        score: progress.score,
        stars: progress.stars,
        completed_at: progress.completedAt ? new Date(progress.completedAt).toISOString() : null,
        unlocked_at: new Date(progress.unlockedAt || Date.now()).toISOString(),
      },
      { onConflict: 'user_id,unit_id' }
    );
  } catch {}
}

/**
 * Instantly synchronizes a newly saved word to Supabase cloud in real-time.
 */
export async function syncWordToCloud(userId: string, input: SaveWordInput): Promise<void> {
  if (!isSupabaseConfigured || !userId) return;
  try {
    await supabase.from('user_vocabulary').upsert(
      {
        user_id: userId,
        word: input.word.trim(),
        translation: input.translation,
        phonetic: input.phonetic,
        language: input.language,
        saved_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,word,language' }
    );
  } catch (err) {
    console.warn('[Sync] Failed to sync word to cloud:', err);
  }
}

/**
 * Instantly removes a deleted word from Supabase cloud.
 */
export async function deleteWordFromCloud(userId: string, word: string, language: string): Promise<void> {
  if (!isSupabaseConfigured || !userId) return;
  try {
    await supabase
      .from('user_vocabulary')
      .delete()
      .eq('user_id', userId)
      .eq('word', word.trim())
      .eq('language', language);
  } catch (err) {
    console.warn('[Sync] Failed to delete word from cloud:', err);
  }
}

export async function clearAllWordsFromCloud(userId: string): Promise<void> {
  if (!isSupabaseConfigured || !userId) return;
  try {
    await supabase
      .from('user_vocabulary')
      .delete()
      .eq('user_id', userId);
  } catch (err) {
    console.warn('[Sync] Failed to clear vocabulary from cloud:', err);
  }
}

// 60-second throttle prevents repeated full cloud syncs on rapid tab switching (saves ~95% Supabase DB load)
const SYNC_COOLDOWN_MS = 60 * 1000;
let lastSyncAt = 0;
let lastSyncedUserId: string | null = null;

/**
 * Bidirectional Sync Engine:
 * Synchronizes local SQLite database with Supabase Cloud PostgreSQL.
 * Ensures zero-latency offline reading while preserving cloud backups across devices.
 */
export async function syncCloudData(userId: string, force = false): Promise<SyncResult> {
  if (!isSupabaseConfigured || !userId) {
    return { syncedBooks: 0, syncedProgress: 0, syncedVocabulary: 0 };
  }

  const now = Date.now();
  if (!force && lastSyncedUserId === userId && now - lastSyncAt < SYNC_COOLDOWN_MS) {
    return { syncedBooks: 0, syncedProgress: 0, syncedVocabulary: 0, syncedCurriculum: 0 };
  }
  lastSyncAt = now;
  lastSyncedUserId = userId;

  try {
    // 1. Sync Saved Books
    const localSavedBooks = await getAllSavedBooks();
    if (localSavedBooks.length > 0) {
      const rowsToUpsert = localSavedBooks.map((b) => ({
        user_id: userId,
        book_id: b.bookId,
        status: b.status,
      }));
      await supabase.from('user_saved_books').upsert(rowsToUpsert, { onConflict: 'user_id,book_id' });
    }

    // Pull Remote Saved Books down to local
    const { data: remoteBooks } = await supabase
      .from('user_saved_books')
      .select('book_id, status')
      .eq('user_id', userId);

    if (remoteBooks) {
      for (const rb of remoteBooks) {
        await setSavedStatus(rb.book_id, rb.status as any).catch(() => {});
      }
    }

    // 2. Sync Reading Progress
    const localProgress = await getAllReadingProgress();
    if (localProgress.length > 0) {
      const progressToUpsert = localProgress.map((p) => ({
        user_id: userId,
        book_id: p.bookId,
        last_location: p.lastLocation,
        percent: p.percent,
      }));
      await supabase.from('user_reading_progress').upsert(progressToUpsert, { onConflict: 'user_id,book_id' });
    }

    // Pull Remote Reading Progress
    const { data: remoteProgress } = await supabase
      .from('user_reading_progress')
      .select('book_id, last_location, percent')
      .eq('user_id', userId);

    if (remoteProgress) {
      for (const rp of remoteProgress) {
        await saveReadingProgress(rp.book_id, rp.last_location, rp.percent).catch(() => {});
      }
    }

    // 3. Sync Vocabulary (All Languages)
    const localWords = await listSavedWords();
    if (localWords.length > 0) {
      const vocabToUpsert = localWords.map((w) => ({
        user_id: userId,
        word: w.word,
        translation: w.translation,
        phonetic: w.phonetic,
        language: w.language,
        review_count: w.reviewCount,
      }));
      await supabase.from('user_vocabulary').upsert(vocabToUpsert, { onConflict: 'user_id,word,language' });
    }

    // Pull Remote Vocabulary for user
    const { data: remoteVocab } = await supabase
      .from('user_vocabulary')
      .select('word, translation, phonetic, language, review_count')
      .eq('user_id', userId);

    if (remoteVocab && remoteVocab.length > 0) {
      for (const rv of remoteVocab) {
        await saveWord({
          word: rv.word,
          translation: rv.translation,
          phonetic: rv.phonetic,
          language: rv.language as any,
        }).catch(() => {});
      }
    }

    // 4. Sync A0-C1 Curriculum Lesson Progress (Push local -> Pull remote)
    let syncedCurriculum = 0;
    try {
      const localCurr = await getAllUserProgress();
      if (localCurr.length > 0) {
        const currRows = localCurr.map((c) => ({
          user_id: userId,
          unit_id: c.unitId,
          level_id: c.levelId,
          status: c.status,
          score: c.score,
          stars: c.stars,
          completed_at: c.completedAt ? new Date(c.completedAt).toISOString() : null,
          unlocked_at: new Date(c.unlockedAt || Date.now()).toISOString(),
        }));
        await supabase.from('user_curriculum_progress').upsert(currRows, { onConflict: 'user_id,unit_id' });
      }

      const { data: remoteCurr } = await supabase
        .from('user_curriculum_progress')
        .select('unit_id, level_id, status, score, stars, completed_at, unlocked_at')
        .eq('user_id', userId);

      if (remoteCurr && remoteCurr.length > 0) {
        for (const rc of remoteCurr) {
          await saveUnitProgress({
            unitId: rc.unit_id,
            levelId: rc.level_id as LevelId,
            status: rc.status as UnitStatus,
            score: Number(rc.score || 0),
            stars: Number(rc.stars || 0),
            completedAt: rc.completed_at ? new Date(rc.completed_at).getTime() : undefined,
            unlockedAt: rc.unlocked_at ? new Date(rc.unlocked_at).getTime() : Date.now(),
          }).catch(() => {});
        }
        syncedCurriculum = remoteCurr.length;
      } else {
        syncedCurriculum = localCurr.length;
      }
    } catch {}

    return {
      syncedBooks: remoteBooks?.length ?? localSavedBooks.length,
      syncedProgress: remoteProgress?.length ?? localProgress.length,
      syncedVocabulary: remoteVocab?.length ?? localWords.length,
      syncedCurriculum,
    };
  } catch (err) {
    if (__DEV__) console.warn('[Sync] SyncCloudData error:', err);
    return {
      syncedBooks: 0,
      syncedProgress: 0,
      syncedVocabulary: 0,
      error: err instanceof Error ? err.message : 'Sync failed',
    };
  }
}
