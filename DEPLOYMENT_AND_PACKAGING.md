# CNC Command — Deployment & Packaging Guide

Complete operational guide for running **CNC Command** locally, deploying the \$0/month cloud stack (**Neon + Cloudflare R2/Supabase S3 + Render + Vercel**), configuring factory LAN kiosks, and building **Windows `.exe`** and **Android `.apk`** installers.

---

## 1. Local Development (1-Command Setup)

### Prerequisites
- **Node.js** `>= 22` (LTS recommended)
- **pnpm** `>= 10` (`corepack enable` or `npm i -g pnpm`)
- **Docker Desktop** (for local PostgreSQL 16)

### Environment Variables
Copy the example file at the repository root and customize only if needed:

```powershell
# Windows PowerShell
Copy-Item .env.example .env

# macOS / Linux
cp .env.example .env
```

All required variables are validated at API boot via `apps/api/src/lib/env.ts`:

| Variable | Default / Example | Purpose |
|---|---|---|
| `PORT` | `4000` | API listen port |
| `NODE_ENV` | `development` | `development` \| `test` \| `production` |
| `PUBLIC_API_URL` | `http://localhost:4000` | Public base URL used for signed local upload links |
| `DATABASE_URL` | `postgresql://postgres:postgres@localhost:5432/cnc_command` | Runtime connection string (pooled on Neon) |
| `DIRECT_URL` | `postgresql://postgres:postgres@localhost:5432/cnc_command` | Direct unpooled connection string for Prisma CLI migrations |
| `TEST_DATABASE_URL` | `postgresql://postgres:postgres@localhost:5432/cnc_command_test` | Isolated test database (name **must** end with `_test`) |
| `DB_SSL` | `false` | Set `true` for Neon / cloud PostgreSQL SSL |
| `JWT_SECRET` | `>= 32 chars` in prod | Signing secret for 15-minute access JWTs |
| `UPLOAD_SIGNING_SECRET` | `>= 32 chars` in prod | HMAC-SHA256 secret for local signed media URLs |
| `CORS_ORIGINS` | `http://localhost:5173,http://localhost:4173` | Comma-separated allowed browser origins |
| `STORAGE_DRIVER` | `local` | `local` (writes to `./uploads`) \| `s3` (R2/Supabase/AWS S3) |
| `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | — | Required when `STORAGE_DRIVER=s3` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | — | Optional SMTP for OTP emails (logs to stdout in dev) |
| `ENABLE_TEST_ROUTES` | `false` | Exposes `POST /api/test/reset-rate-limits` only when `NODE_ENV=test` |
| `VITE_API_URL` | `http://localhost:4000` | Default API URL baked into `@cnc/web` builds |

### Start PostgreSQL, Migrate, Seed & Run
```bash
# 1. Install workspace dependencies
pnpm install

# 2. Start PostgreSQL 16 (docker/init-db.sql runs only on fresh volumes)
docker compose up -d

# 3. Ensure cnc_command_test exists even if reusing an existing Docker volume
pnpm db:ensure-test

# 4. Run Prisma migrations and idempotent two-pass seed
pnpm db:setup

# 5. Start @cnc/api (:4000) and @cnc/web (:5173) concurrently
pnpm dev
```

> **Why `pnpm db:ensure-test` matters:** PostgreSQL only executes `/docker-entrypoint-initdb.d/init-db.sql` when the data volume is initialized for the very first time. If you already had a local Postgres volume before pulling this repo, run `pnpm db:ensure-test` once so `cnc_command_test` is created before running `pnpm test` or `pnpm test:e2e`.

### First-Time Playwright Browser Setup
```bash
pnpm exec playwright install chromium
pnpm test:e2e
```

### Seeded Demo Accounts & Kiosk PINs
All seeded login accounts have `emailVerified: true` and password **`Password@123`**:

| Role | Email | Linked Employee |
|---|---|---|
| Admin | `admin@cnccommand.local` | — |
| Lead | `lead@cnccommand.local` | — |
| Operator | `operator@cnccommand.local` | `OP-4201` (Marcus Webb) |

Seeded Attendance / Quick PIN Switch employees:

| Code | Name | Shift | Seeded Status | PIN |
|---|---|---|---|---|
| `OP-4201` | Marcus Webb | Shift A | `on_site` | `1234` |
| `OP-4202` | Priya Nair | Shift B | `absent` | `2345` |
| `OP-4203` | Rajesh Verma | Shift A | `on_site` | `3456` |
| `OP-4204` | Vikram Singh | Night Shift | `absent` | `4567` |

---

## 2. Free Cloud Deployment (\$0/month Stack)

### Step A — Neon PostgreSQL (Database)
1. Create a free project at [Neon](https://neon.tech) and copy both connection strings:
   - **Pooled** connection string → set as `DATABASE_URL`
   - **Direct (unpooled)** connection string → set as `DIRECT_URL`
2. Set `DB_SSL=true` in your API environment variables.

### Step B — Cloudflare R2 or Supabase S3 (Persistent Media Storage)
Render's free filesystem is ephemeral, so set `STORAGE_DRIVER=s3` in production so technical drawings and gallery photos survive container restarts.

Create an S3-compatible bucket and configure:
```env
STORAGE_DRIVER=s3
S3_BUCKET=cnc-command-uploads
S3_REGION=auto
S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
S3_ACCESS_KEY_ID=<your-access-key>
S3_SECRET_ACCESS_KEY=<your-secret-key>
```
Presigned read URLs are issued automatically with a **3600-second (1 hour)** TTL.

### Step C — Render Web Service (`@cnc/api`)
Create a **Web Service** connected to your Git repo with:
- **Runtime:** Node `22`
- **Build Command:**
  ```bash
  pnpm install && pnpm --filter @cnc/shared build && pnpm --filter @cnc/api db:generate && pnpm --filter @cnc/api exec prisma migrate deploy
  ```
- **Start Command:**
  ```bash
  pnpm --filter @cnc/api start
  ```
- **Health Check Path:** `/health`
- **Required Production Environment Variables:**
  - `NODE_ENV=production`
  - `PORT=4000` (or Render's injected port)
  - `PUBLIC_API_URL=https://<your-render-service>.onrender.com`
  - `DATABASE_URL=<neon-pooled-url>`
  - `DIRECT_URL=<neon-direct-url>`
  - `DB_SSL=true`
  - `JWT_SECRET=<random-secret-at-least-32-chars>`
  - `UPLOAD_SIGNING_SECRET=<random-secret-at-least-32-chars>`
  - `CORS_ORIGINS=https://<your-vercel-app>.vercel.app`
  - `STORAGE_DRIVER=s3` + all `S3_*` variables above
  - Optional: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` (without SMTP, Admins can still provision verified accounts directly inside `/settings`)

> In `NODE_ENV=production`, the API intentionally refuses to boot if `JWT_SECRET` or `UPLOAD_SIGNING_SECRET` is missing or shorter than 32 characters, or if `STORAGE_DRIVER=s3` and any S3 credential is missing.

### Step D — Vercel (`@cnc/web` & PWA)
Import the repository in Vercel with:
- **Root Directory:** `.` (monorepo root)
- **Build Command:**
  ```bash
  pnpm --filter @cnc/shared build && pnpm --filter @cnc/web build
  ```
- **Output Directory:** `apps/web/dist`
- **Environment Variable:**
  ```env
  VITE_API_URL=https://<your-render-service>.onrender.com
  ```
- SPA routing rewrites are already configured in `apps/web/vercel.json`.

---

## 3. Local Factory LAN Setup

To run CNC Command entirely on-premises without cloud hosting:

1. Run PostgreSQL and `@cnc/api` on a shop-floor PC with a static LAN IP (e.g., `192.168.1.50`).
2. Set `PUBLIC_API_URL=http://192.168.1.50:4000` and include client origins in `CORS_ORIGINS` (note: `http://localhost:*`, `https://localhost`, `capacitor://localhost`, and Electron `null` origins are allowed automatically).
3. On each Android tablet or Windows desktop kiosk, open the Login screen, expand the **Factory Server URL** drawer, and save `http://192.168.1.50:4000`.
4. **Camera / QR Scanner Limitation on HTTP LAN:** Browsers block `navigator.mediaDevices.getUserMedia` on insecure HTTP origins (`http://192.168.x.x`). Use one of:
   - The **Android APK** (`capacitor.config.ts` enables cleartext + native camera permission)
   - The **Windows `.exe`** desktop client
   - **HTTPS** web deployment / `localhost`
   - Or the built-in **USB/Bluetooth scanner token input** and **Operator PIN pad** fallback shown automatically on insecure origins.

---

## 4. Packaging Native Installers

### Windows Desktop (`.exe` Installer & Portable)
Build `@cnc/shared`, the native web bundle (`apps/web/dist-native` with relative `./` base and no PWA service worker), Electron TypeScript, icons, and Windows installers:

```bash
pnpm build:win
```

Output artifacts are placed in `apps/desktop/release/`:
- `CNC-Command-Setup-<version>.exe` (NSIS installer with directory selection)
- `CNC-Command-Portable-<version>.exe` (standalone portable executable)

> **Windows Symlink / Code-Signing Note:** Unsigned local builds set `"signAndEditExecutable": false` in `apps/desktop/package.json` to avoid `winCodeSign` symlink extraction errors on standard Windows accounts. If you later enable code signing and `electron-builder` reports a symlink-privilege error, enable **Windows Developer Mode** (*Settings → System → For developers*) or run your terminal as **Administrator**.

### Android Tablet / Phone (`.apk`)
1. Build the native web bundle and sync into the Capacitor Android project:
   ```bash
   pnpm build:android:sync
   ```
   This outputs to `apps/web/dist-native` (`base: './'`, `HashRouter`, no service worker) and syncs it into `apps/web/android/`.
2. **Debug APK (for immediate shop-floor testing):**
   - **Windows:**
     ```powershell
     cd apps\web\android
     .\gradlew.bat assembleDebug
     ```
   - **macOS / Linux:**
     ```bash
     cd apps/web/android
     ./gradlew assembleDebug
     ```
   Output APK: `apps/web/android/app/build/outputs/apk/debug/app-debug.apk`.
3. **Production Release APK:**
   Configure a signing keystore in Android Studio or `apps/web/android/app/build.gradle`, then run `.\gradlew.bat assembleRelease` (Windows) or `./gradlew assembleRelease` (macOS/Linux).
4. `AndroidManifest.xml` is pre-patched with `INTERNET`, `CAMERA`, and `android:usesCleartextTraffic="true"` for factory LAN HTTP servers.
