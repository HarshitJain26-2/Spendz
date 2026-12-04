# Spendz — Deployment Guide

## 1. Prerequisites
- Node.js 20+ and npm
- Expo CLI / EAS CLI (`npm install -g eas-cli`)
- Authenticated Expo account (`eas login`)
- Supabase project with SQL Editor access

---

## 2. Database Setup (Supabase)
1. Open your Supabase Dashboard → **SQL Editor**.
2. **Existing database:** Run `supabase/migrations/09_harden_invite_and_group_rls.sql` (ensure migrations `01`–`08` were already applied).
3. **Fresh database:** Run `supabase/full_setup.sql` in full.
4. Verify in **Database → Replication (`supabase_realtime`)** that these tables are enabled:
   - `groups`
   - `group_members`
   - `group_invites`
   - `group_expenses`
   - `group_expense_participants`
   - `group_settlements`

---

## 3. Pre-Release Verification Commands
Run all checks from `Spendz/`:
```bash
npx tsc --noEmit
npx expo install --check
npx expo-doctor
npm test
npm audit --omit=dev
```

---

## 4. Web Production Build
```bash
npx expo export --platform web --output-dir dist
```
**Important Hosting Header Requirement:**  
`app.json` configures `expo-sqlite` web support using `Cross-Origin-Embedder-Policy: credentialless` and `Cross-Origin-Opener-Policy: same-origin`. Configure your static host (Vercel, Netlify, Cloudflare Pages, Nginx) to return these headers on all responses:
```
Cross-Origin-Embedder-Policy: credentialless
Cross-Origin-Opener-Policy: same-origin
```

---

## 5. Android Build & Release (EAS)
1. **Preview APK (Internal Testing):**
   ```bash
   eas build -p android --profile preview
   ```
2. **Production AAB (Google Play Store):**
   ```bash
   eas build -p android --profile production
   ```
3. Before submitting to Google Play Console:
   - Replace `[OWNER ACTION REQUIRED]` placeholders in `src/app/settings/privacy-policy.tsx` and `src/app/settings/terms.tsx`.
   - Host your Privacy Policy URL publicly and enter it in Play Console → App Content → Privacy Policy.
   - Complete Google Play **Data Safety** form (Email, Name, Optional Phone, Camera for QR scanning, App interactions/financial records).
   - Provide a test account in Play Console → App Access if login is required for review.
