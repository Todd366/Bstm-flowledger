-- Self-service FlowLedger company registration.
-- A newly authenticated user can create one company and become its first manager.
CREATE OR REPLACE FUNCTION public.fl_register_company(p_company_name text, p_full_name text)
RETURNS TABLE(company_id text, profile_id uuid, profile_name text, profile_role text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_company_id text;
  v_name text := trim(coalesce(p_full_name,''));
  v_company text := trim(coalesce(p_company_name,''));
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Sign in before registering a company';
  END IF;
  IF length(v_name) < 2 OR length(v_name) > 100 THEN
    RAISE EXCEPTION 'Enter your full name (2 to 100 characters)';
  END IF;
  IF length(v_company) < 2 OR length(v_company) > 120 THEN
    RAISE EXCEPTION 'Enter a company name (2 to 120 characters)';
  END IF;
  IF EXISTS (SELECT 1 FROM public.fl_profiles p WHERE p.id = v_user_id) THEN
    RAISE EXCEPTION 'This account already has a FlowLedger company profile';
  END IF;
  v_company_id := 'FL-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,16));
  INSERT INTO public.fl_companies(id,name) VALUES (v_company_id,v_company);
  INSERT INTO public.fl_profiles(id,company_id,name,role)
  VALUES (v_user_id,v_company_id,v_name,'manager');
  RETURN QUERY SELECT v_company_id,v_user_id,v_name,'manager'::text;
END;
$$;
REVOKE ALL ON FUNCTION public.fl_register_company(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fl_register_company(text,text) TO authenticated;
