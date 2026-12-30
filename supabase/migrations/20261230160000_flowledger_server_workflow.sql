-- FlowLedger server-backed custody workflow.
-- Consolidated, idempotent schema/policy migration matching the live project changes.
-- Requires the base FlowLedger tables and helper functions fl_company_id() / fl_role().

ALTER TABLE public.fl_batches
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'in_storage',
  ADD COLUMN IF NOT EXISTS custody text NOT NULL DEFAULT 'company',
  ADD COLUMN IF NOT EXISTS remaining_quantity integer;

UPDATE public.fl_batches
SET remaining_quantity = quantity
WHERE remaining_quantity IS NULL;

ALTER TABLE public.fl_batches
  ALTER COLUMN remaining_quantity SET NOT NULL,
  ALTER COLUMN remaining_quantity SET DEFAULT 0;

ALTER TABLE public.fl_batches DROP CONSTRAINT IF EXISTS fl_batches_status_check;
ALTER TABLE public.fl_batches ADD CONSTRAINT fl_batches_status_check
  CHECK (status IN ('in_storage','dispatch_prepared','dispatched','completed'));

ALTER TABLE public.fl_batches DROP CONSTRAINT IF EXISTS fl_batches_custody_check;
ALTER TABLE public.fl_batches ADD CONSTRAINT fl_batches_custody_check
  CHECK (custody IN ('company','transporter','receiver'));

ALTER TABLE public.fl_batches DROP CONSTRAINT IF EXISTS fl_batches_remaining_quantity_check;
ALTER TABLE public.fl_batches ADD CONSTRAINT fl_batches_remaining_quantity_check
  CHECK (remaining_quantity >= 0);

ALTER TABLE public.fl_dispatches
  ADD COLUMN IF NOT EXISTS driver_id uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS product_name text,
  ADD COLUMN IF NOT EXISTS signature_path text,
  ADD COLUMN IF NOT EXISTS signed_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS signed_at timestamptz;

UPDATE public.fl_dispatches d
SET product_name = b.product
FROM public.fl_batches b
WHERE d.batch_id = b.id AND d.product_name IS NULL;

ALTER TABLE public.fl_photos
  ADD COLUMN IF NOT EXISTS record_id text,
  ADD COLUMN IF NOT EXISTS dispatch_id text REFERENCES public.fl_dispatches(id) ON DELETE CASCADE;

CREATE TABLE IF NOT EXISTS public.fl_app_errors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.fl_companies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('storekeeper','dispatcher','driver','receiver','manager')),
  message text NOT NULL,
  component_stack text,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.fl_app_errors DROP CONSTRAINT IF EXISTS fl_app_errors_role_check;
ALTER TABLE public.fl_app_errors ADD CONSTRAINT fl_app_errors_role_check
  CHECK (role IN ('storekeeper','dispatcher','driver','receiver','manager'));

CREATE INDEX IF NOT EXISTS fl_app_errors_company_time_idx
  ON public.fl_app_errors (company_id, occurred_at DESC);

ALTER TABLE public.fl_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fl_dispatches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fl_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fl_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fl_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fl_app_errors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS fl_batches_ins ON public.fl_batches;
CREATE POLICY fl_batches_ins ON public.fl_batches
  FOR INSERT TO authenticated
  WITH CHECK (company_id = public.fl_company_id() AND public.fl_role() IN ('storekeeper','manager'));

DROP POLICY IF EXISTS fl_batches_upd ON public.fl_batches;
CREATE POLICY fl_batches_upd ON public.fl_batches
  FOR UPDATE TO authenticated
  USING (company_id = public.fl_company_id() AND public.fl_role() IN ('storekeeper','manager'))
  WITH CHECK (company_id = public.fl_company_id() AND public.fl_role() IN ('storekeeper','manager'));

DROP POLICY IF EXISTS fl_batches_sel ON public.fl_batches;
CREATE POLICY fl_batches_sel ON public.fl_batches
  FOR SELECT TO authenticated
  USING (
    company_id = public.fl_company_id()
    AND (
      public.fl_role() IN ('storekeeper','manager')
      OR (
        public.fl_role() = 'driver'
        AND EXISTS (
          SELECT 1 FROM public.fl_dispatches d
          WHERE d.batch_id = fl_batches.id AND d.driver_id = auth.uid()
        )
      )
      OR (
        public.fl_role() = 'receiver'
        AND EXISTS (
          SELECT 1 FROM public.fl_dispatches d
          WHERE d.batch_id = fl_batches.id AND d.status = 'in_transit'
        )
      )
    )
  );

DROP POLICY IF EXISTS fl_dispatches_ins ON public.fl_dispatches;
CREATE POLICY fl_dispatches_ins ON public.fl_dispatches
  FOR INSERT TO authenticated
  WITH CHECK (company_id = public.fl_company_id() AND public.fl_role() IN ('storekeeper','manager'));

DROP POLICY IF EXISTS fl_dispatches_sel ON public.fl_dispatches;
CREATE POLICY fl_dispatches_sel ON public.fl_dispatches
  FOR SELECT TO authenticated
  USING (
    company_id = public.fl_company_id()
    AND (
      public.fl_role() IN ('storekeeper','dispatcher','manager')
      OR (public.fl_role() = 'driver' AND driver_id = auth.uid())
      OR (public.fl_role() = 'receiver' AND status = 'in_transit')
    )
  );

DROP POLICY IF EXISTS fl_dispatches_upd ON public.fl_dispatches;
DROP POLICY IF EXISTS fl_dispatches_upd_dispatcher ON public.fl_dispatches;
CREATE POLICY fl_dispatches_upd_dispatcher ON public.fl_dispatches
  FOR UPDATE TO authenticated
  USING (
    company_id = public.fl_company_id()
    AND public.fl_role() IN ('dispatcher','manager')
    AND (public.fl_role() = 'manager' OR status = 'pending_approval')
  )
  WITH CHECK (
    company_id = public.fl_company_id()
    AND public.fl_role() IN ('dispatcher','manager')
    AND (
      public.fl_role() = 'manager'
      OR (
        status = 'approved'
        AND driver_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM public.fl_profiles p
          WHERE p.id = driver_id AND p.company_id = public.fl_company_id() AND p.role = 'driver'
        )
      )
    )
  );

DROP POLICY IF EXISTS fl_dispatches_upd_driver ON public.fl_dispatches;
CREATE POLICY fl_dispatches_upd_driver ON public.fl_dispatches
  FOR UPDATE TO authenticated
  USING (
    company_id = public.fl_company_id()
    AND public.fl_role() = 'driver'
    AND driver_id = auth.uid()
    AND status = 'approved'
  )
  WITH CHECK (
    company_id = public.fl_company_id()
    AND public.fl_role() = 'driver'
    AND driver_id = auth.uid()
    AND status = 'in_transit'
  );

DROP POLICY IF EXISTS fl_dispatches_upd_receiver ON public.fl_dispatches;
CREATE POLICY fl_dispatches_upd_receiver ON public.fl_dispatches
  FOR UPDATE TO authenticated
  USING (company_id = public.fl_company_id() AND public.fl_role() = 'receiver' AND status = 'in_transit')
  WITH CHECK (company_id = public.fl_company_id() AND public.fl_role() = 'receiver' AND status = 'completed' AND custody = 'receiver');

DROP POLICY IF EXISTS fl_receipts_sel ON public.fl_receipts;
CREATE POLICY fl_receipts_sel ON public.fl_receipts
  FOR SELECT TO authenticated
  USING (
    company_id = public.fl_company_id()
    AND (
      public.fl_role() IN ('storekeeper','dispatcher','receiver','manager')
      OR EXISTS (
        SELECT 1 FROM public.fl_dispatches d
        WHERE d.id = fl_receipts.dispatch_id AND d.driver_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS fl_receipts_ins ON public.fl_receipts;
CREATE POLICY fl_receipts_ins ON public.fl_receipts
  FOR INSERT TO authenticated
  WITH CHECK (company_id = public.fl_company_id() AND public.fl_role() IN ('receiver','manager'));

DROP POLICY IF EXISTS fl_receipts_upd ON public.fl_receipts;
CREATE POLICY fl_receipts_upd ON public.fl_receipts
  FOR UPDATE TO authenticated
  USING (company_id = public.fl_company_id() AND public.fl_role() = 'manager')
  WITH CHECK (company_id = public.fl_company_id() AND public.fl_role() = 'manager');

DROP POLICY IF EXISTS fl_incidents_sel ON public.fl_incidents;
CREATE POLICY fl_incidents_sel ON public.fl_incidents
  FOR SELECT TO authenticated
  USING (
    company_id = public.fl_company_id()
    AND (
      public.fl_role() IN ('storekeeper','dispatcher','receiver','manager')
      OR EXISTS (
        SELECT 1 FROM public.fl_dispatches d
        WHERE d.id = fl_incidents.dispatch_id AND d.driver_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS fl_incidents_ins ON public.fl_incidents;
CREATE POLICY fl_incidents_ins ON public.fl_incidents
  FOR INSERT TO authenticated
  WITH CHECK (company_id = public.fl_company_id() AND public.fl_role() IN ('receiver','manager'));

DROP POLICY IF EXISTS fl_incidents_upd ON public.fl_incidents;
CREATE POLICY fl_incidents_upd ON public.fl_incidents
  FOR UPDATE TO authenticated
  USING (company_id = public.fl_company_id() AND public.fl_role() = 'manager')
  WITH CHECK (company_id = public.fl_company_id() AND public.fl_role() = 'manager');

DROP POLICY IF EXISTS fl_photos_sel ON public.fl_photos;
CREATE POLICY fl_photos_sel ON public.fl_photos
  FOR SELECT TO authenticated
  USING (
    company_id = public.fl_company_id()
    AND (
      public.fl_role() IN ('storekeeper','dispatcher','receiver','manager')
      OR (
        public.fl_role() = 'driver'
        AND dispatch_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM public.fl_dispatches d
          WHERE d.id = fl_photos.dispatch_id AND d.driver_id = auth.uid()
        )
      )
    )
  );

DROP POLICY IF EXISTS fl_photos_ins ON public.fl_photos;
CREATE POLICY fl_photos_ins ON public.fl_photos
  FOR INSERT TO authenticated
  WITH CHECK (
    company_id = public.fl_company_id()
    AND (
      public.fl_role() IN ('storekeeper','manager')
      OR (
        public.fl_role() = 'driver'
        AND dispatch_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM public.fl_dispatches d
          WHERE d.id = fl_photos.dispatch_id AND d.company_id = public.fl_company_id() AND d.driver_id = auth.uid()
        )
      )
      OR (
        public.fl_role() = 'receiver'
        AND dispatch_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM public.fl_dispatches d
          WHERE d.id = fl_photos.dispatch_id AND d.company_id = public.fl_company_id() AND d.status = 'in_transit'
        )
      )
    )
  );

DROP POLICY IF EXISTS fl_photos_upd ON public.fl_photos;

DROP POLICY IF EXISTS fl_app_errors_ins ON public.fl_app_errors;
CREATE POLICY fl_app_errors_ins ON public.fl_app_errors
  FOR INSERT TO authenticated
  WITH CHECK (
    company_id = public.fl_company_id()
    AND user_id = auth.uid()
    AND role = public.fl_role()
  );

DROP POLICY IF EXISTS fl_app_errors_sel_manager ON public.fl_app_errors;
CREATE POLICY fl_app_errors_sel_manager ON public.fl_app_errors
  FOR SELECT TO authenticated
  USING (company_id = public.fl_company_id() AND public.fl_role() = 'manager');

INSERT INTO storage.buckets (id, name, public)
VALUES ('flowledger-evidence','flowledger-evidence',false)
ON CONFLICT (id) DO UPDATE SET public = false;

DROP POLICY IF EXISTS flowledger_evidence_select ON storage.objects;
CREATE POLICY flowledger_evidence_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'flowledger-evidence'
    AND (storage.foldername(name))[1] = public.fl_company_id()
    AND EXISTS (
      SELECT 1 FROM public.fl_photos p
      WHERE p.path = storage.objects.name AND p.company_id = public.fl_company_id()
    )
  );

DROP POLICY IF EXISTS flowledger_evidence_update ON storage.objects;
DROP POLICY IF EXISTS flowledger_evidence_delete ON storage.objects;
DROP POLICY IF EXISTS flowledger_evidence_insert ON storage.objects;
CREATE POLICY flowledger_evidence_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'flowledger-evidence' AND (storage.foldername(name))[1] = public.fl_company_id());

REVOKE ALL ON TABLE public.fl_batches, public.fl_dispatches, public.fl_incidents, public.fl_receipts, public.fl_photos, public.fl_app_errors FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.fl_batches, public.fl_dispatches, public.fl_incidents, public.fl_receipts TO authenticated;
GRANT SELECT, INSERT ON TABLE public.fl_photos TO authenticated;
GRANT SELECT, INSERT ON TABLE public.fl_app_errors TO authenticated;

CREATE OR REPLACE FUNCTION public.fl_prepare_dispatch(p_dispatch jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_company_id text := public.fl_company_id();
  v_batch_id text := p_dispatch->>'batch_id';
  v_dispatch_id text := p_dispatch->>'id';
  v_quantity integer := (p_dispatch->>'quantity')::integer;
  v_remaining integer;
  v_packed_path text := p_dispatch->'photos'->'packed'->>'path';
  v_sealed_path text := p_dispatch->'photos'->'sealed'->>'path';
BEGIN
  IF auth.uid() IS NULL OR public.fl_role() NOT IN ('storekeeper','manager') THEN
    RAISE EXCEPTION 'Not authorized to prepare dispatches';
  END IF;
  IF v_company_id IS NULL OR v_batch_id IS NULL OR v_dispatch_id IS NULL OR v_quantity IS NULL OR v_quantity <= 0
    OR coalesce(trim(p_dispatch->>'product_name'),'') = '' THEN
    RAISE EXCEPTION 'Missing company, batch, product or valid dispatch quantity';
  END IF;
  IF v_packed_path IS NULL OR v_sealed_path IS NULL
    OR v_packed_path NOT LIKE v_company_id || '/%'
    OR v_sealed_path NOT LIKE v_company_id || '/%' THEN
    RAISE EXCEPTION 'Packed and sealed evidence must be uploaded to this company';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.fl_photos WHERE path=v_packed_path AND company_id=v_company_id AND batch_id=v_batch_id AND dispatch_id=v_dispatch_id)
    OR NOT EXISTS (SELECT 1 FROM public.fl_photos WHERE path=v_sealed_path AND company_id=v_company_id AND batch_id=v_batch_id AND dispatch_id=v_dispatch_id) THEN
    RAISE EXCEPTION 'Packed and sealed evidence metadata is missing';
  END IF;
  SELECT remaining_quantity INTO v_remaining
  FROM public.fl_batches
  WHERE id=v_batch_id AND company_id=v_company_id AND status='in_storage'
  FOR UPDATE;
  IF NOT FOUND OR v_remaining < v_quantity THEN
    RAISE EXCEPTION 'Batch is no longer available or has insufficient remaining quantity';
  END IF;
  INSERT INTO public.fl_dispatches (
    id, company_id, batch_id, product_name, quantity, status, custody, prepared_by, prepared_at, photos, updated_at
  ) VALUES (
    v_dispatch_id, v_company_id, v_batch_id, p_dispatch->>'product_name', v_quantity,
    'pending_approval', 'company', coalesce(p_dispatch->>'prepared_by',auth.uid()::text),
    coalesce(NULLIF(p_dispatch->>'prepared_at','')::timestamptz,now()),
    coalesce(p_dispatch->'photos','{}'::jsonb), now()
  );
  UPDATE public.fl_batches
  SET remaining_quantity=remaining_quantity-v_quantity,
      status=CASE WHEN remaining_quantity-v_quantity > 0 THEN 'in_storage' ELSE 'dispatch_prepared' END,
      updated_at=now()
  WHERE id=v_batch_id AND company_id=v_company_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.fl_complete_receipt(p_receipt jsonb, p_incident jsonb DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_company_id text := public.fl_company_id();
  v_dispatch_id text := p_receipt->>'dispatch_id';
  v_dispatch_batch_id text;
  v_expected_quantity integer;
  v_received_quantity integer;
  v_has_incident boolean := coalesce((p_receipt->>'has_incident')::boolean,false);
  v_signature_path text := p_receipt->>'signature_path';
  v_received_photo_path text := p_receipt->'photos'->'received'->>'path';
  v_now timestamptz := now();
BEGIN
  IF auth.uid() IS NULL OR public.fl_role() NOT IN ('receiver','manager') THEN
    RAISE EXCEPTION 'Not authorized to complete a receipt';
  END IF;
  IF v_company_id IS NULL OR v_dispatch_id IS NULL OR p_receipt->>'id' IS NULL THEN
    RAISE EXCEPTION 'Missing company, receipt or dispatch context';
  END IF;
  v_received_quantity := NULLIF(p_receipt->>'quantity_received','')::integer;
  IF v_received_quantity IS NULL OR v_received_quantity <= 0 THEN
    RAISE EXCEPTION 'Received quantity must be a positive whole number';
  END IF;
  IF p_receipt->>'condition' IS NULL OR p_receipt->>'condition' NOT IN ('intact','damaged') THEN
    RAISE EXCEPTION 'Receipt condition is invalid';
  END IF;
  IF v_signature_path IS NULL OR v_signature_path NOT LIKE v_company_id || '/%'
    OR v_received_photo_path IS NULL OR v_received_photo_path NOT LIKE v_company_id || '/%' THEN
    RAISE EXCEPTION 'A company-scoped received-items photo and receiver signature are required';
  END IF;
  IF v_has_incident IS DISTINCT FROM (p_incident IS NOT NULL) THEN
    RAISE EXCEPTION 'Incident details must match the receipt incident flag';
  END IF;
  SELECT batch_id, quantity INTO v_dispatch_batch_id, v_expected_quantity
  FROM public.fl_dispatches
  WHERE id=v_dispatch_id AND company_id=v_company_id AND status='in_transit'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dispatch is no longer in transit or is outside your company';
  END IF;
  IF p_receipt->>'batch_id' IS DISTINCT FROM v_dispatch_batch_id THEN
    RAISE EXCEPTION 'Receipt batch does not match the dispatch batch';
  END IF;
  IF EXISTS (SELECT 1 FROM public.fl_receipts WHERE dispatch_id=v_dispatch_id AND company_id=v_company_id) THEN
    RAISE EXCEPTION 'A receipt already exists for this dispatch';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.fl_photos WHERE path=v_received_photo_path AND company_id=v_company_id AND batch_id=v_dispatch_batch_id AND dispatch_id=v_dispatch_id)
    OR NOT EXISTS (SELECT 1 FROM public.fl_photos WHERE path=v_signature_path AND company_id=v_company_id AND batch_id=v_dispatch_batch_id AND dispatch_id=v_dispatch_id AND record_id=p_receipt->>'id' AND kind='receiver-signature') THEN
    RAISE EXCEPTION 'Received-items photo or signature evidence metadata is missing';
  END IF;
  IF p_incident IS NOT NULL THEN
    IF p_incident->>'id' IS NULL
      OR p_incident->>'batch_id' IS DISTINCT FROM v_dispatch_batch_id
      OR NULLIF(p_incident->>'qty_expected','')::integer IS DISTINCT FROM v_expected_quantity
      OR NULLIF(p_incident->>'qty_received','')::integer IS DISTINCT FROM v_received_quantity
      OR coalesce(trim(p_incident->>'reason'),'') = ''
      OR p_incident->'photos'->'damage'->>'path' IS NULL THEN
      RAISE EXCEPTION 'Incident details do not match the dispatch and receipt';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.fl_photos
      WHERE path=p_incident->'photos'->'damage'->>'path'
        AND company_id=v_company_id AND batch_id=v_dispatch_batch_id AND dispatch_id=v_dispatch_id
    ) THEN
      RAISE EXCEPTION 'Damage/discrepancy evidence metadata is missing';
    END IF;
    INSERT INTO public.fl_incidents (
      id, company_id, batch_id, dispatch_id, type, qty_expected, qty_received,
      condition, reason, custody_at_incident, reported_by, reported_at, photos, updated_at
    ) VALUES (
      p_incident->>'id', v_company_id, v_dispatch_batch_id, v_dispatch_id,
      p_incident->>'type', v_expected_quantity, v_received_quantity, p_incident->>'condition',
      p_incident->>'reason', p_incident->>'custody_at_incident',
      coalesce(p_incident->>'reported_by',auth.uid()::text),
      coalesce(NULLIF(p_incident->>'reported_at','')::timestamptz,v_now),
      coalesce(p_incident->'photos','{}'::jsonb), v_now
    );
  END IF;
  INSERT INTO public.fl_receipts (
    id, company_id, batch_id, dispatch_id, quantity_received, condition,
    received_by, received_at, has_incident, signature_path, signed_by, signed_at, photos
  ) VALUES (
    p_receipt->>'id', v_company_id, v_dispatch_batch_id, v_dispatch_id,
    v_received_quantity, p_receipt->>'condition',
    coalesce(p_receipt->>'received_by',auth.uid()::text),
    coalesce(NULLIF(p_receipt->>'received_at','')::timestamptz,v_now),
    v_has_incident, v_signature_path, auth.uid(),
    coalesce(NULLIF(p_receipt->>'signed_at','')::timestamptz,v_now),
    coalesce(p_receipt->'photos','{}'::jsonb)
  );
  UPDATE public.fl_dispatches
  SET status='completed', custody='receiver',
      received_at=coalesce(NULLIF(p_receipt->>'received_at','')::timestamptz,v_now),
      received_by=coalesce(p_receipt->>'received_by',auth.uid()::text),
      received_qty=v_received_quantity,
      updated_at=v_now
  WHERE id=v_dispatch_id AND company_id=v_company_id AND status='in_transit';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dispatch changed before receipt completion';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.fl_prepare_dispatch(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fl_prepare_dispatch(jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.fl_complete_receipt(jsonb,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fl_complete_receipt(jsonb,jsonb) TO authenticated;
