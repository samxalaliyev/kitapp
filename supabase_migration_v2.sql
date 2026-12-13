-- ====================================================================
-- LITERA PRODUCTION MIGRATION v2 (Safe & Idempotent for Live Supabase DB)
-- ====================================================================
-- Paste and execute this entire script once in Supabase SQL Editor.
-- It safely upgrades your existing database WITHOUT deleting any user data.

-- 1. Extend subscription_plan ENUM for 3-Month & future Max AI tiers
ALTER TYPE public.subscription_plan ADD VALUE IF NOT EXISTS 'premium_quarterly';
ALTER TYPE public.subscription_plan ADD VALUE IF NOT EXISTS 'max_monthly';
ALTER TYPE public.subscription_plan ADD VALUE IF NOT EXISTS 'max_yearly';

-- 2. Fix P0 Privacy Leak on public.profiles (stop exposing emails to public)
DROP POLICY IF EXISTS "Public read leaderboard profile info" ON public.profiles;
DROP POLICY IF EXISTS "Users read own profile" ON public.profiles;
CREATE POLICY "Users read own profile"
  ON public.profiles FOR SELECT
  USING (auth.uid() = id OR public.is_admin());

-- 3. Create Privacy-Safe Weekly Leaderboard RPC (exposes ZERO emails/roles/plans)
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

-- 4. Add Cloud Sync Table for A0-C1 Curriculum Lesson Progress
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

ALTER TABLE public.user_curriculum_progress ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users access own curriculum progress" ON public.user_curriculum_progress;
CREATE POLICY "Users access own curriculum progress"
  ON public.user_curriculum_progress FOR ALL
  USING (auth.uid() = user_id);

DROP TRIGGER IF EXISTS set_curriculum_updated_at ON public.user_curriculum_progress;
CREATE TRIGGER set_curriculum_updated_at
  BEFORE UPDATE ON public.user_curriculum_progress
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 5. Ensure delete_user_account also cleans user_curriculum_progress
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
      RETURN jsonb_build_object('success', false, 'error', 'Unauthorized.');
    END IF;
    v_target_id := target_user_id;
  ELSE
    v_target_id := auth.uid();
  END IF;

  IF v_target_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'No active user session.');
  END IF;

  DELETE FROM public.user_vocabulary WHERE user_id = v_target_id;
  DELETE FROM public.user_saved_books WHERE user_id = v_target_id;
  DELETE FROM public.user_reading_progress WHERE user_id = v_target_id;
  DELETE FROM public.user_curriculum_progress WHERE user_id = v_target_id;
  DELETE FROM public.user_daily_usage WHERE user_id = v_target_id;
  DELETE FROM public.subscription_logs WHERE user_id = v_target_id;
  DELETE FROM public.profiles WHERE id = v_target_id;
  DELETE FROM auth.users WHERE id = v_target_id;

  RETURN jsonb_build_object('success', true, 'deleted_user_id', v_target_id);
EXCEPTION
  WHEN OTHERS THEN
    RETURN jsonb_build_object('success', false, 'error', SQLERRM, 'code', SQLSTATE);
END;
$$;

