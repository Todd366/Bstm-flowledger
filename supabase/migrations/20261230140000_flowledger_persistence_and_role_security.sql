-- FlowLedger server persistence, private evidence and role enforcement.
-- Safe to apply after the base FlowLedger schema has been created.

ALTER TABLE public.fl_batches
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'in_storage',
  ADD COLUMN IF NOT EXISTS custody text NOT NULL DEFAULT 'company';

ALTER TABLE public.fl_dispatches
  ADD COLUMN IF NOT EXISTS signature_path text,
  ADD COLUMN IF NOT EXISTS signed_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS signed_at timestamptz,
  ADD COLUMN IF NOT EXISTS driver_id uuid REFERENCES auth.users(id);

ALTER TABLE public.fl_batches DROP CONSTRAINT IF EXISTS fl_batches_status_check;
ALTER TABLE public.fl_batches ADD CONSTRAINT fl_batches_status_check
  CHECK (status IN ('in_storage','dispatch_prepared','dispatched','completed'));
ALTER TABLE public.fl_batches DROP CONSTRAINT IF EXISTS fl_batches_custody_check;
ALTER TABLE public.fl_batches ADD CONSTRAINT fl_batches_custody_check
  CHECK (custody IN ('company','transporter','receiver'));

CREATE TABLE IF NOT EXISTS public.fl_receipts (
  id text PRIMARY KEY,
  company_id text NOT NULL REFERENCES public.fl_companies(id),
  batch_id text NOT NULL REFERENCES public.fl_batches(id),
  dispatch_id text NOT NULL UNIQUE REFERENCES public.fl_dispatches(id),
  quantity_received integer NOT NULL CHECK (quantity_received >= 0),
  condition text NOT NULL CHECK (condition IN ('intact','damaged')),
  received_by text NOT NULL,
  received_at timestamptz NOT NULL,
  has_incident boolean NOT NULL DEFAULT false,
  signature_path text,
  signed_by uuid REFERENCES auth.users(id),
  signed_at timestamptz,
  photos jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.fl_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fl_photos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS fl_batches_ins ON public.fl_batches;
DROP POLICY IF EXISTS fl_batches_upd ON public.fl_batches;
CREATE POLICY fl_batches_ins ON public.fl_batches FOR INSERT TO authenticated
  WITH CHECK (company_id=public.fl_company_id() AND public.fl_role() IN ('storekeeper','manager'));
CREATE POLICY fl_batches_upd ON public.fl_batches FOR UPDATE TO authenticated
  USING (company_id=public.fl_company_id() AND public.fl_role() IN ('storekeeper','manager'))
  WITH CHECK (company_id=public.fl_company_id() AND public.fl_role() IN ('storekeeper','manager'));

DROP POLICY IF EXISTS fl_dispatches_ins ON public.fl_dispatches;
DROP POLICY IF EXISTS fl_dispatches_upd ON public.fl_dispatches;
DROP POLICY IF EXISTS fl_dispatches_upd_dispatcher ON public.fl_dispatches;
DROP POLICY IF EXISTS fl_dispatches_upd_driver ON public.fl_dispatches;
DROP POLICY IF EXISTS fl_dispatches_upd_receiver ON public.fl_dispatches;
CREATE POLICY fl_dispatches_ins ON public.fl_dispatches FOR INSERT TO authenticated
  WITH CHECK (company_id=public.fl_company_id() AND public.fl_role() IN ('storekeeper','manager'));
CREATE POLICY fl_dispatches_upd_dispatcher ON public.fl_dispatches FOR UPDATE TO authenticated
  USING (company_id=public.fl_company_id() AND public.fl_role() IN ('dispatcher','manager') AND (public.fl_role()='manager' OR status='pending_approval'))
  WITH CHECK (company_id=public.fl_company_id() AND public.fl_role() IN ('dispatcher','manager') AND (
    public.fl_role()='manager' OR (
      status='approved' AND driver_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.fl_profiles p
        WHERE p.id=driver_id AND p.company_id=public.fl_company_id() AND p.role='driver'
      )
    )
  ));
CREATE POLICY fl_dispatches_upd_driver ON public.fl_dispatches FOR UPDATE TO authenticated
  USING (company_id=public.fl_company_id() AND public.fl_role()='driver' AND driver_id=auth.uid() AND status='approved')
  WITH CHECK (company_id=public.fl_company_id() AND public.fl_role()='driver' AND driver_id=auth.uid() AND status='in_transit');
CREATE POLICY fl_dispatches_upd_receiver ON public.fl_dispatches FOR UPDATE TO authenticated
  USING (company_id=public.fl_company_id() AND public.fl_role()='receiver' AND status='in_transit')
  WITH CHECK (company_id=public.fl_company_id() AND public.fl_role()='receiver' AND status='completed' AND custody='receiver');

DROP POLICY IF EXISTS fl_incidents_ins ON public.fl_incidents;
DROP POLICY IF EXISTS fl_incidents_upd ON public.fl_incidents;
CREATE POLICY fl_incidents_ins ON public.fl_incidents FOR INSERT TO authenticated
  WITH CHECK (company_id=public.fl_company_id() AND public.fl_role() IN ('receiver','manager'));
CREATE POLICY fl_incidents_upd ON public.fl_incidents FOR UPDATE TO authenticated
  USING (company_id=public.fl_company_id() AND public.fl_role()='manager')
  WITH CHECK (company_id=public.fl_company_id() AND public.fl_role()='manager');

DROP POLICY IF EXISTS fl_receipts_sel ON public.fl_receipts;
DROP POLICY IF EXISTS fl_receipts_ins ON public.fl_receipts;
DROP POLICY IF EXISTS fl_receipts_upd ON public.fl_receipts;
CREATE POLICY fl_receipts_sel ON public.fl_receipts FOR SELECT TO authenticated
  USING (company_id=public.fl_company_id());
CREATE POLICY fl_receipts_ins ON public.fl_receipts FOR INSERT TO authenticated
  WITH CHECK (company_id=public.fl_company_id() AND public.fl_role() IN ('receiver','manager'));
CREATE POLICY fl_receipts_upd ON public.fl_receipts FOR UPDATE TO authenticated
  USING (company_id=public.fl_company_id() AND public.fl_role()='manager')
  WITH CHECK (company_id=public.fl_company_id() AND public.fl_role()='manager');

DROP POLICY IF EXISTS fl_photos_sel ON public.fl_photos;
DROP POLICY IF EXISTS fl_photos_ins ON public.fl_photos;
DROP POLICY IF EXISTS fl_photos_upd ON public.fl_photos;
CREATE POLICY fl_photos_sel ON public.fl_photos FOR SELECT TO authenticated
  USING (company_id=public.fl_company_id());
CREATE POLICY fl_photos_ins ON public.fl_photos FOR INSERT TO authenticated
  WITH CHECK (company_id=public.fl_company_id() AND public.fl_role() IN ('storekeeper','dispatcher','driver','receiver','manager'));
CREATE POLICY fl_photos_upd ON public.fl_photos FOR UPDATE TO authenticated
  USING (company_id=public.fl_company_id() AND public.fl_role()='manager')
  WITH CHECK (company_id=public.fl_company_id() AND public.fl_role()='manager');

INSERT INTO storage.buckets (id,name,public)
VALUES ('flowledger-evidence','flowledger-evidence',false)
ON CONFLICT (id) DO UPDATE SET public=false;

DROP POLICY IF EXISTS flowledger_evidence_select ON storage.objects;
DROP POLICY IF EXISTS flowledger_evidence_insert ON storage.objects;
DROP POLICY IF EXISTS flowledger_evidence_update ON storage.objects;
DROP POLICY IF EXISTS flowledger_evidence_delete ON storage.objects;
CREATE POLICY flowledger_evidence_select ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id='flowledger-evidence' AND (storage.foldername(name))[1]=public.fl_company_id());
CREATE POLICY flowledger_evidence_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id='flowledger-evidence' AND (storage.foldername(name))[1]=public.fl_company_id());
CREATE POLICY flowledger_evidence_update ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id='flowledger-evidence' AND (storage.foldername(name))[1]=public.fl_company_id())
  WITH CHECK (bucket_id='flowledger-evidence' AND (storage.foldername(name))[1]=public.fl_company_id());
CREATE POLICY flowledger_evidence_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id='flowledger-evidence' AND (storage.foldername(name))[1]=public.fl_company_id());

-- Supabase default grants are broad; explicitly remove anonymous table access.
REVOKE ALL ON TABLE public.fl_batches,public.fl_dispatches,public.fl_incidents,public.fl_receipts,public.fl_photos FROM anon;
GRANT SELECT,INSERT,UPDATE ON TABLE public.fl_batches,public.fl_dispatches,public.fl_incidents,public.fl_receipts,public.fl_photos TO authenticated;
