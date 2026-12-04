# Spendz — Environment Variables Guide

## Required Variables

| Variable | Purpose | Required | Where Configured |
| :--- | :--- | :---: | :--- |
| `EXPO_PUBLIC_SUPABASE_URL` | Supabase project REST/Realtime base URL | Yes | `.env`, `eas.json` (`env`), `app.json` (`extra.supabaseUrl`) |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Supabase public anon/publishable key | Yes | `.env`, `eas.json` (`env`), `app.json` (`extra.supabaseAnonKey`) |

## Security Rules
- **NEVER** put `SUPABASE_SERVICE_ROLE_KEY`, database passwords, or JWT signing secrets in `.env`, `app.json`, `eas.json`, or `src/`.
- `.env` is gitignored (`.gitignore`) for local Metro development (`npx expo start`).
- Standalone EAS APK/AAB builds do not upload `.env`, so `eas.json` (`development`, `preview`, `production` `env` blocks) and `app.json` (`expo.extra`) supply the public URL and publishable anon key.

## Local Setup
Copy `.env.example` to `.env`:
```env
EXPO_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your_publishable_anon_key
```
