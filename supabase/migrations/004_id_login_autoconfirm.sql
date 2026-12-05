-- ============================================================================
-- CricPulse: 004_id_login_autoconfirm.sql
-- Confirm any pending signups (such as your first admin account) and
-- auto-confirm simple ID accounts (@cricpulse.local) on signup.
-- ============================================================================

-- 1. Confirm any existing unconfirmed accounts immediately
UPDATE auth.users
SET email_confirmed_at = COALESCE(email_confirmed_at, NOW())
WHERE email_confirmed_at IS NULL;

-- 2. Auto-confirm simple User ID accounts (@cricpulse.local) on signup
CREATE OR REPLACE FUNCTION public.auto_confirm_id_accounts()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = auth, public
AS $$
BEGIN
  IF NEW.email LIKE '%@cricpulse.local' THEN
    NEW.email_confirmed_at := COALESCE(NEW.email_confirmed_at, NOW());
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_confirm_id_accounts ON auth.users;
CREATE TRIGGER trg_auto_confirm_id_accounts
  BEFORE INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.auto_confirm_id_accounts();
