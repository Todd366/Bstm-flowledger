# FlowLedger implementation notes

This file replaces an older rebuild summary that contained unverified claims about performance, security, subscription billing, PIN authentication and production readiness.

## Current implementation on branch flowledger/server-persistence

- Supabase Auth email/password sign-in.
- Company role lookup through public.fl_profiles.
- Server reads for batches, dispatches, receipts and incidents.
- Company-scoped RLS is applied by Supabase; the client does not use a service-role key.
- Intake, dispatch and departure evidence is uploaded to the private flowledger-evidence bucket.
- Evidence metadata is recorded in public.fl_photos.
- Dispatch approval selects a real company driver profile and stores its Auth UUID.
- Driver screen shows only dispatches assigned to that driver's Auth UUID.
- Receiver signature is drawn on a canvas and uploaded as private evidence.
- Receipt, optional incident and dispatch completion are committed by public.fl_complete_receipt in one database transaction.
- Manager timeline PDF and JSON data export are available.
- Simulated GPS progress and fabricated GPS coordinates have been removed.
- README and quick-start instructions now describe the prototype accurately.

## Not yet verified

- No company or profile rows currently exist in the connected FlowLedger database; there is one Auth user and zero companies/profiles.
- No real role account can yet complete sign-in against an assigned company.
- No two-device dispatch/receipt test has been performed.
- Weak-network retries and expired-session refresh are not fully tested.
- No database backup restore test has been performed.
- The in-app privacy and terms notice is a working draft awaiting legal review.
- Production deployment must be confirmed against the final tested commit.
- Vercel has multiple linked FlowLedger projects; canonical project cleanup remains outstanding.

Build success does not prove end-to-end operation. Do not label the application production-ready or customer-ready until the above operational checks have been completed.
