-- ====================================================================
-- LITERA ENTERPRISE SUPABASE DATABASE SCHEMA & RLS SECURITY POLICIES
-- ====================================================================
-- Fresh setup script for Supabase SQL Editor (https://supabase.com/dashboard).
-- For upgrading an EXISTING production database safely without data loss,
-- run `supabase_migration_v2.sql` instead.

-- 1. ENUMS FOR ROLES, SUBSCRIPTION TIERS & STATUS
CREATE TYPE public.user_role AS ENUM ('free', 'premium', 'admin');
CREATE TYPE public.subscription_plan AS ENUM (
  'free',
  'premium_monthly',
  'premium_quarterly',
  'premium_yearly',
  'max_monthly',
  'max_yearly'
);
CREATE TYPE public.subscription_status AS ENUM ('active', 'canceled', 'past_due', 'expired');

-- 2. PROFILES TABLE (Linked 1-to-1 with auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  display_name TEXT,
  avatar_url TEXT,
  role public.user_role NOT NULL DEFAULT 'free',
  subscription_plan public.subscription_plan NOT NULL DEFAULT 'free',
  subscription_status public.subscription_status NOT NULL DEFAULT 'active',
  subscription_expires_at TIMESTAMPTZ,
  xp INT NOT NULL DEFAULT 0,
  weekly_xp INT NOT NULL DEFAULT 0,
  last_xp_week TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. DAILY USAGE & REWARDED AD BONUS TRACKING
CREATE TABLE IF NOT EXISTS public.user_daily_usage (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  usage_date DATE NOT NULL DEFAULT CURRENT_DATE,
  translations_count INT NOT NULL DEFAULT 0,
  bonus_translations INT NOT NULL DEFAULT 0,
  rewarded_ads_watched INT NOT NULL DEFAULT 0,
  interstitial_ads_shown INT NOT NULL DEFAULT 0,
  unlocked_themes TEXT[] DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, usage_date)
);

-- 4. USER SAVED BOOKS (Library Sync)
CREATE TABLE IF NOT EXISTS public.user_saved_books (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  book_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'saved',
  saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, book_id)
);

-- 5. USER READING PROGRESS (Progress Sync)
CREATE TABLE IF NOT EXISTS public.user_reading_progress (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  book_id TEXT NOT NULL,
  last_location TEXT NOT NULL DEFAULT '',
  percent INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, book_id)
);

-- 6. USER VOCABULARY BANK (Vocabulary Sync)
CREATE TABLE IF NOT EXISTS public.user_vocabulary (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  word TEXT NOT NULL,
  translation TEXT,
  phonetic TEXT,
  language TEXT NOT NULL,
  review_count INT NOT NULL DEFAULT 0,
  saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, word, language)
);

-- 7. USER CURRICULUM PROGRESS (A0-C1 Lesson Map Sync)
CREATE TABLE IF NOT EXISTS public.user_curriculum_progress (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  unit_id TEXT NOT NULL,
  level_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'locked',
  score INT NOT NULL DEFAULT 0,
  stars INT NOT NULL DEFAULT 0,
  completed_at TIMESTAMPTZ,
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, unit_id)
);

-- 8. SUBSCRIPTION LOGS (Audit Trail for Webhooks & Payments)
CREATE TABLE IF NOT EXISTS public.subscription_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  previous_plan public.subscription_plan,
  new_plan public.subscription_plan,
  details JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. BOOKS MASTER CATALOG (Standard Ebooks Collection)
CREATE TABLE IF NOT EXISTS public.books (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  author TEXT NOT NULL,
  summary TEXT,
  cover_url TEXT,
  epub_url TEXT NOT NULL,
  languages TEXT[] DEFAULT '{"en"}',
  download_count INT DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_books_title ON public.books (title);
CREATE INDEX IF NOT EXISTS idx_books_author ON public.books (author);
CREATE INDEX IF NOT EXISTS idx_books_download_count ON public.books (download_count DESC);

-- ====================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ====================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_daily_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_saved_books ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_reading_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_vocabulary ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_curriculum_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.books ENABLE ROW LEVEL SECURITY;

-- Books Public Read Policy
CREATE POLICY "Public read access on books" ON public.books FOR SELECT USING (true);

-- Safe admin check function (SECURITY DEFINER prevents infinite recursion in RLS)
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Strict Profiles Policies (Prevents public scraping of user emails / subscription plans)
CREATE POLICY "Users read own profile" ON public.profiles FOR SELECT USING (auth.uid() = id OR public.is_admin());
CREATE POLICY "Users can update own profile" ON public.profiles FOR UPDATE USING (auth.uid() = id);
CREATE POLICY "Users can delete own profile" ON public.profiles FOR DELETE USING (auth.uid() = id);
CREATE POLICY "Admins full access profiles" ON public.profiles FOR ALL USING (public.is_admin());

-- Privacy-Safe Weekly Leaderboard RPC (Exposes ONLY display_name, avatar_url, xp, weekly_xp — NEVER email or role)
CREATE OR REPLACE FUNCTION public.get_weekly_leaderboard(p_limit INT DEFAULT 60)
RETURNS TABLE (
  id UUID,
  display_name TEXT,
  avatar_url TEXT,
  xp INT,
  weekly_xp INT
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p.id,
    COALESCE(NULLIF(TRIM(p.display_name), ''), 'Reader') AS display_name,
    p.avatar_url,
    p.xp,
    p.weekly_xp
  FROM public.profiles p
  ORDER BY p.weekly_xp DESC, p.xp DESC
  LIMIT LEAST(GREATEST(p_limit, 1), 100);
$$;

GRANT EXECUTE ON FUNCTION public.get_weekly_leaderboard(INT) TO anon, authenticated;

-- User Data Policies
CREATE POLICY "Users access own daily usage" ON public.user_daily_usage FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Users access own saved books" ON public.user_saved_books FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Users access own reading progress" ON public.user_reading_progress FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Users access own vocabulary" ON public.user_vocabulary FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Users access own curriculum progress" ON public.user_curriculum_progress FOR ALL USING (auth.uid() = user_id);

-- Subscription Logs Policies
CREATE POLICY "Users read own subscription logs" ON public.subscription_logs FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Admins full access subscription logs" ON public.subscription_logs FOR ALL USING (public.is_admin());

-- ====================================================================
-- AUTOMATIC USER SIGNUP TRIGGER
-- ====================================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, email, display_name, role, subscription_plan)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', SPLIT_PART(NEW.email, '@', 1)),
    'free',
    'free'
  )
  ON CONFLICT (id) DO UPDATE
  SET email = EXCLUDED.email,
      display_name = COALESCE(EXCLUDED.display_name, public.profiles.display_name);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Automatic updated_at trigger
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER set_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_usage_updated_at BEFORE UPDATE ON public.user_daily_usage FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_curriculum_updated_at BEFORE UPDATE ON public.user_curriculum_progress FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ====================================================================
-- PRIVILEGE ESCALATION PROTECTION TRIGGER (SEC-01)
-- Only service_role (webhooks/backend) can modify role or subscription columns.
-- ====================================================================

CREATE OR REPLACE FUNCTION public.prevent_profile_privilege_escalation()
RETURNS TRIGGER AS $$
BEGIN
  IF (auth.role() <> 'service_role') THEN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Security violation: Users are not permitted to change their own role.';
    END IF;
    IF NEW.subscription_plan IS DISTINCT FROM OLD.subscription_plan THEN
      RAISE EXCEPTION 'Security violation: Subscription plan cannot be modified directly by client.';
    END IF;
    IF NEW.subscription_status IS DISTINCT FROM OLD.subscription_status THEN
      RAISE EXCEPTION 'Security violation: Subscription status cannot be modified directly by client.';
    END IF;
    IF NEW.subscription_expires_at IS DISTINCT FROM OLD.subscription_expires_at THEN
      RAISE EXCEPTION 'Security violation: Subscription expiration cannot be modified directly by client.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_prevent_profile_privilege_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_profile_privilege_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_profile_privilege_escalation();

-- ====================================================================
-- USER ACCOUNT DELETION RPC (Google Play Policy Compliance)
-- ====================================================================

CREATE OR REPLACE FUNCTION public.delete_user_account(target_user_id UUID DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_target_id UUID;
  v_caller_role TEXT;
BEGIN
  v_caller_role := auth.role();

  IF target_user_id IS NOT NULL THEN
    IF v_caller_role = 'authenticated' AND target_user_id <> auth.uid() AND NOT public.is_admin() THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'Unauthorized. Users may only delete their own account.'
      );
    END IF;
    v_target_id := target_user_id;
  ELSE
    v_target_id := auth.uid();
  END IF;

  IF v_target_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'No active user session and no target user ID specified.'
    );
  END IF;

  DELETE FROM public.user_vocabulary WHERE user_id = v_target_id;
  DELETE FROM public.user_saved_books WHERE user_id = v_target_id;
  DELETE FROM public.user_reading_progress WHERE user_id = v_target_id;
  DELETE FROM public.user_curriculum_progress WHERE user_id = v_target_id;
  DELETE FROM public.user_daily_usage WHERE user_id = v_target_id;
  DELETE FROM public.subscription_logs WHERE user_id = v_target_id;
  DELETE FROM public.profiles WHERE id = v_target_id;
  DELETE FROM auth.users WHERE id = v_target_id;

  RETURN jsonb_build_object(
    'success', true,
    'message', 'User account and all associated data permanently deleted.',
    'deleted_user_id', v_target_id
  );
EXCEPTION
  WHEN OTHERS THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', SQLERRM,
      'code', SQLSTATE
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.delete_user_account(UUID) FROM public;
REVOKE EXECUTE ON FUNCTION public.delete_user_account(UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.delete_user_account(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_user_account(UUID) TO service_role;
