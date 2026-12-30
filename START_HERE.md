# FlowLedger — current operating notes

FlowLedger is a custody-tracking prototype. It is not yet cleared for customer onboarding or paid subscriptions.

The current branch replaces local-only operational persistence with Supabase-backed company records, private evidence uploads, role-specific dispatch updates, and a drawn receiver signature. The receipt transaction is committed through a database function.

## Run locally

```bash
npm install
npm start
npm run build
```

Configure `REACT_APP_SUPABASE_URL` and `REACT_APP_SUPABASE_ANON_KEY` in the local environment before starting.

## Access

There are no demo PINs. Sign-in requires a Supabase Auth account with a matching `fl_profiles` row and an existing `fl_companies` row. Driver accounts must be assigned by the dispatcher when approving a dispatch.

## Before a real pilot

1. Provision a company and the five role accounts through a controlled onboarding procedure.
2. Test the complete flow using separate phones and accounts.
3. Verify evidence uploads and signature reads after signing out and back in.
4. Test network interruption and retry behavior.
5. Complete backup and restore verification.
6. Obtain legal review of the privacy notice and terms.
7. Confirm the tested commit is the production deployment and that rollback works.

Do not rely on older repository documents that claim demo PIN login, localStorage-based production data, monetization readiness, or completed end-to-end testing. Those statements are obsolete.
