# FlowLedger-Ω

**Purpose:** company-scoped custody tracking for goods from intake through dispatch, transport and signed receipt.

**Release state:** implementation branch build and unit checks pass. The live production version has not been updated, and the application is not yet end-to-end verified or production-ready.

**CI:** 4 validation unit tests passed and the optimized React production build passed on commit `9d9e0ec5b627c62b4e10718b18c226c8de11e600`.

## Current workflow

- Storekeeper: record a batch and attach intake evidence.
- Storekeeper: prepare a dispatch and attach packing/seal evidence.
- Dispatcher: approve a dispatch and assign an authenticated company driver.
- Driver: view only deliveries assigned to that account and record departure evidence.
- Receiver: record received quantity and condition, attach evidence, draw a signature, and submit the receipt.
- Manager: review timelines, incidents, analytics, and export a PDF or JSON snapshot.

## Backend

The application uses Supabase Auth and the FlowLedger tables in the configured Supabase project. Operational records are read from and written to `fl_batches`, `fl_dispatches`, `fl_receipts`, `fl_incidents`, and `fl_photos`. Evidence files are uploaded to the private `flowledger-evidence` bucket under a company-scoped folder.

The receipt workflow uses the `fl_complete_receipt` database function so the incident (when present), receipt, and dispatch completion are committed in one database transaction. Evidence files are uploaded before that transaction; an interrupted submission may leave an unreferenced private file that requires later cleanup.

## Required environment variables

Set these in Vercel for Preview and Production:

- `REACT_APP_SUPABASE_URL`
- `REACT_APP_SUPABASE_ANON_KEY` (Supabase publishable/anon key; never a service-role key)

## Company onboarding prerequisite

An authenticated user must have a row in `public.fl_profiles` with their Auth UUID, company ID, name, and one of the supported roles: `storekeeper`, `dispatcher`, `driver`, `receiver`, or `manager`. The company must exist in `public.fl_companies`. Driver accounts must be provisioned before dispatchers can assign deliveries.

No demo PINs, hardcoded master keys, demo company records, or test accounts are shipped by this app.

## Development

```bash
npm install
npm start
npm run build
```

## Verification still required

- Create/provision a real company and role accounts using an approved onboarding process.
- Run a multi-account, two-device dispatch and receipt test.
- Test camera permissions, private evidence upload, signature persistence, weak-network handling, and refresh/re-login behavior.
- Verify role boundaries with separate storekeeper, dispatcher, driver, receiver, and manager accounts.
- Configure and execute a database backup restore test.
- Have the privacy notice and terms legally reviewed before onboarding external users.
- Confirm the deployed version matches the tested commit and verify rollback.
- Configure operational monitoring and a support contact.

Passing a build is not equivalent to a tested workflow. A successful test on one account is not proof of cross-device operation or company isolation.


## Account creation and first-time setup

The sign-in screen includes **Create account** and **Forgot password?** actions.

1. Create an account with an email address and a password of at least 8 characters.
2. If Supabase email confirmation is enabled, confirm the email and sign in.
3. On first sign-in, complete company setup with your full name and company name.
4. The first account registered for a company becomes that company's manager.
5. Staff accounts and their company roles must currently be provisioned by an authorized project administrator. In-app staff invitations and role administration are not implemented yet.

The company registration database function requires an authenticated user, creates the company and first manager profile atomically, and is not executable by anonymous users. Staff onboarding remains an administrator task; do not create profiles for email addresses that have not first been provisioned in Supabase Auth. Never share account passwords or access tokens.
