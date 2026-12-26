# CNC Command

Full-stack workshop terminal and MES platform for CNC production control, job routing, H1–H8 kinetic timelines, G-code editing with live 2D toolpath preview, inventory alerts, attendance kiosks, reporting, and 32-row RBAC administration.

## Monorepo Layout

| Package | Name | Stack |
|---|---|---|
| `packages/shared` | `@cnc/shared` | Zod DTOs, RBAC matrix, production/OEE/shift math, pure-TS 2D G-code parser |
| `apps/api` | `@cnc/api` | Node 22, Hono, Prisma 7, PostgreSQL 16, JWT/refresh rotation, SSE, local/S3 signed uploads |
| `apps/web` | `@cnc/web` | Vite, React 19, Tailwind CSS v4, TanStack Query, Recharts, PWA, Capacitor 7 (Android) |
| `apps/desktop` | `@cnc/desktop` | Electron + `electron-builder` (Windows NSIS & Portable) |

## Quick Start

```bash
# 1. Configure environment (root .env only)
cp .env.example .env

# 2. Install dependencies
pnpm install

# 3. Start PostgreSQL 16 & ensure test database exists
docker compose up -d
pnpm db:ensure-test

# 4. Run Prisma migrations and idempotent two-pass seed
pnpm db:setup

# 5. Start API (:4000) and Web (:5173) concurrently
pnpm dev
```

On Windows PowerShell, use `Copy-Item .env.example .env` in step 1.

## Root Scripts

| Command | Description |
|---|---|
| `pnpm dev` | Run `@cnc/api` and `@cnc/web` concurrently |
| `pnpm typecheck` | Build `@cnc/shared` and typecheck all workspaces |
| `pnpm test` | Run `@cnc/shared` unit tests and `@cnc/api` integration tests |
| `pnpm test:e2e` | Run the Playwright E2E suite against `cnc_command_test` |
| `pnpm build` | Build `@cnc/shared`, `@cnc/web` (PWA), and `@cnc/desktop` |
| `pnpm build:android:sync` | Build native web bundle (`dist-native`) and sync Capacitor Android |
| `pnpm build:win` | Build native web bundle and package Windows `.exe` installers |
| `pnpm db:setup` | Apply Prisma migrations and run the idempotent seed |
| `pnpm db:ensure-test` | Create `cnc_command_test` if missing on an existing Docker volume |

## Documentation

- Deployment (\$0/month Neon + R2/S3 + Render + Vercel), Factory LAN setup, seeded demo credentials, and installer packaging: [DEPLOYMENT_AND_PACKAGING.md](./DEPLOYMENT_AND_PACKAGING.md)
- Master Technical Specification: [Spec.txt](./Spec.txt)
