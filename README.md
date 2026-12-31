# Northstar

**Plan Your Days. Build Your Future.**

Northstar is a responsive personal productivity app for daily checklists, date-range plans with milestones, and a visual board for long-term goals. It runs locally without an account and can use Supabase Auth, PostgreSQL, and private Storage for cross-device sync.

## Requirements

- Node.js 20.9 or newer
- npm
- A Supabase project (optional for local-only use)

## Install and run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). New workspaces start empty, and changes are saved in the current browser automatically.

Useful checks:

```bash
npm run lint
npx tsc --noEmit
npm run build
```

## Configure Supabase

1. Create a Supabase project and copy its project URL and publishable (or legacy anon) key.
2. Copy `.env.example` to `.env.local` and set:

   ```dotenv
   NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=your-publishable-or-anon-key
   ```

3. Apply the SQL migrations in `supabase/migrations/` in order from the Supabase SQL Editor, or from the Supabase CLI:

   ```bash
   supabase login
   supabase link --project-ref your-project-ref
   supabase db push
   ```

4. In **Authentication → URL Configuration**, set the **Site URL** to `https://nishant-karn2003.github.io/northstar-productivity/`, then add `http://localhost:3000/**` and `https://nishant-karn2003.github.io/northstar-productivity/**` as redirect URLs. The email link returns to the Northstar app path on GitHub Pages.
5. In **Authentication → Sign In / Providers**, keep the **Email** provider enabled and **Confirm email** on for new accounts. Configure custom SMTP under **Authentication → Emails → SMTP Settings**; Supabase's default sender is restricted to project team addresses and very low sending limits. For Mailjet, use `in-v3.mailjet.com` on port `587`, the Mailjet API key as the SMTP username, and the secret key as the SMTP password. Use a verified Mailjet sender address. Mailjet's free plan is limited to 200 emails per day and 6,000 per month; authenticating a domain is recommended for reliable delivery.
6. Under **Authentication → Emails → Templates**, update both **Confirm sign up** and **Magic link or OTP** to include the `{{ .Token }}` variable instead of `{{ .ConfirmationURL }}`. Northstar expects the eight-digit email OTP configured in this Supabase project and verifies it in the app. On a new visit, users can create an account or sign in with their email. Northstar keeps users signed in on this device by default; uncheck **Keep me signed in** to end the session when the browser tab closes. Users can sign out in **Settings → Account & sync**. Use the same email address on each device to sync the same account. Restart the Next.js dev server after changing environment variables.

The migration creates user-owned profile, planning period, milestone, task, vision, and document tables with row-level security. It creates private `vision-images` and `personal-documents` Storage buckets. Signed-in uploads are restricted to each user’s folder; vision images are limited to 5 MB and documents to 20 MB. Do not use a Supabase `service_role` key in this frontend app.

If either public Supabase variable is missing, Northstar clearly shows **Local mode** and keeps workspace records in browser local storage. Fresh workspaces have no sample tasks, plans, or visions. Uploaded local files are stored in IndexedDB and remain on that browser/device. Once signed in, document bytes are stored in the user's private Supabase Storage folder and their metadata syncs through owner-protected tables. Local-only documents do not automatically move to the cloud when signing in; upload them again while signed in to make them available on other devices. Use **Settings → Export backup** to keep a portable JSON copy of workspace records; upload file contents separately if you need a copy of documents.

## Deploy to GitHub Pages

The repository includes a GitHub Actions workflow that builds and deploys the static Next.js export whenever `main` is updated.

1. In the repository, open **Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**.
2. Push to `main` or run **Actions → Deploy Northstar to GitHub Pages → Run workflow**.
3. After the workflow succeeds, open `https://nishant-karn2003.github.io/northstar-productivity/`.
4. To enable Supabase sync, add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` as repository Actions variables under **Settings → Secrets and variables → Actions → Variables**. Then rerun the workflow and add the GitHub Pages URL to Supabase Auth’s allowed redirect URLs.

Without those Supabase variables, the public site works in local-only mode and browser data does not sync between devices.
Plan end-date alarms fire at 9:00 AM local time while Northstar is open. If the site is closed at that time, the reminder appears the next time it is opened. Browser notifications require permission under **Settings → Reminders**; delivery while fully closed requires a push-notification backend.

## Install on mobile

The app includes a web app manifest, 192/512px install icons, Apple touch icon, service worker, and an in-app installation guide in **Settings → Install Northstar**.

- **Android (Chrome):** open the deployed HTTPS site and tap **Install app** in Settings when offered, or use the browser menu and choose **Install app** / **Add to Home screen**.
- **iPhone/iPad (Safari):** open the deployed HTTPS site, tap **Share**, then **Add to Home Screen**.

Sign in to the same Supabase account on each device to sync account data. In local-only mode, data remains on the device where it was created. Browser notifications can be enabled in Settings where supported.

## Features

- Dashboard with daily progress, checklist preview, upcoming tasks, active plans, and rotating daily quote.
- Daily task creation, editing, completion, search, priority filtering, reorder controls, and date navigation.
- Custom date-range plans with progress, milestones, deadlines, archive controls, and status filters.
- Automatic 9:00 AM local-time alarms on plan end dates, with a catch-up reminder after reopening the app.
- Vision cards with categories, target dates, affirmations, status, pinning, public image URLs, and image uploads.
- A private document library for PDF, Office, text, CSV, and Markdown files, with name search, editable priorities, priority sorting, download, and delete controls.
- Calendar overview, light/dark theme, JSON backup import/export, and mobile bottom navigation.
