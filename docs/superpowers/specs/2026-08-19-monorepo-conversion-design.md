# Monorepo Conversion — Design

_Written 2026-08-19. Baseline commit `a0e1c7d` (`main`)._

Converts the single-package Next.js app at the repo root into a pnpm workspace with
independently buildable packages, and splits the backend out of Next.js into a standalone
Fastify server.

Companion documents: `docs/CODEBASE_MAP.md` (what exists today),
`docs/BASELINE_STATUS.md` (what currently builds — nothing).

---

## 1. Goals

1. `apps/web` and `apps/api` are separately buildable, separately runnable, separately deployable.
2. `packages/*` each build on their own to `dist/` with `.d.ts`, consumable by a plain Node process.
3. The repo goes from "nothing builds" to "everything builds, typechecks, and lints green".
4. Auth works end to end — it never has (see BASELINE_STATUS §7.1).

## 2. Decisions

These were settled during brainstorming. Recorded with their reasoning so they are not relitigated.

| # | Decision | Reasoning |
|---|---|---|
| D1 | `apps/api` is a **standalone HTTP server**, not Next route handlers | The backend must be independently deployable and usable by a future mobile client. |
| D2 | **Fastify** | Chosen over Hono/Nest/Express. **Amended during planning:** `fastify-type-provider-zod@7` declares `@fastify/swagger` and `openapi-types` as *required* peers (no `peerDependenciesMeta`), which drags a whole OpenAPI stack in to validate two request bodies. Dropped — handlers call `schema.safeParse(request.body)` directly instead. Same validation, three fewer dependencies. |
| D3 | **Auth moves into the API**; `next-auth` is removed | One source of truth for identity. `next-auth@4` only runs inside Next, so it cannot follow the backend out. |
| D4 | **TypeScript 7 is kept** | User's explicit choice. Costs are contained — see §6. |
| D5 | **Lean structure, no orchestrator** | 5 packages. pnpm workspaces + `tsc --build` project references cover ordering and incrementality. Turborepo drops in later as one file if builds get slow. |
| D6 | **DB-backed sessions** on the existing `Session` model | Revocable, needs **zero migrations**, avoids JWT secret rotation. |

### Verified before designing

Claims below were tested against this repo, not assumed:

- `tsc@7.0.2` emits `.js`, `.d.ts`, `.d.ts.map`, `.js.map` with `composite: true` — works.
- `tsc --build` across two workspace packages resolves references, builds in dependency
  order, is incremental, and the output runs on Node — works.
- `typescript@7`'s main entry exports **only** `{ version, versionMajorMinor }`.
  `typescript-eslint@8.67.0` (latest) reads `ts.Extension` → crashes at rule-load.
  `eslint-config-next` pulls typescript-eslint in transitively, so **eslint is unusable on TS 7**.
  This is not a version bump away.
- `oxlint@1.79.0` runs clean over `app/ lib/ modules/`, exit 0.
- Prisma `Session` model already has `sessionToken @unique`, `userId`, `expires`,
  `onDelete: Cascade` — sufficient for D6 with no schema change.

## 3. Target layout

```
multi-tenant-ticketing-platform/
├── apps/
│   ├── web/                       @ticketing/web     Next 16    :3000
│   │   ├── app/                   layout.tsx, page.tsx, globals.css   (moved from root)
│   │   ├── src/lib/api.ts         typed fetch client → apps/api
│   │   ├── src/env.ts             NEXT_PUBLIC_API_URL
│   │   ├── next.config.ts         (moved) + ignoreBuildErrors + outputFileTracingRoot
│   │   ├── postcss.config.mjs     (moved)
│   │   ├── tsconfig.json
│   │   └── package.json
│   └── api/                       @ticketing/api     Fastify    :4000
│       ├── src/index.ts           bootstrap + listen
│       ├── src/env.ts             DATABASE_URL, SESSION_SECRET, WEB_ORIGIN, PORT, NODE_ENV
│       ├── src/plugins/cors.ts    @fastify/cors, credentials: true
│       ├── src/plugins/cookie.ts  @fastify/cookie
│       ├── src/routes/health.ts
│       ├── src/modules/auth/routes.ts
│       ├── src/modules/auth/service.ts
│       ├── src/modules/auth/session.ts
│       ├── tsconfig.json
│       └── package.json
├── packages/
│   ├── common/                    @ticketing/common
│   │   ├── src/dto/auth.ts        loginSchema, registerSchema, SessionUser
│   │   ├── src/errors.ts          error codes shared across the wire
│   │   └── src/index.ts
│   ├── db/                        @ticketing/db
│   │   ├── prisma/schema.prisma   (moved from /prisma)
│   │   ├── prisma/migrations/     (moved, unchanged — 3 migrations)
│   │   ├── prisma/seed.ts         (moved)
│   │   ├── prisma.config.ts       (moved from root)
│   │   ├── src/generated/prisma/  generator output — gitignored
│   │   ├── src/client.ts          PrismaClient singleton (was lib/prisma.ts)
│   │   └── src/index.ts
│   └── config/                    @ticketing/config  (no build step)
│       ├── tsconfig/base.json
│       ├── tsconfig/node.json
│       ├── tsconfig/next.json
│       └── oxlint/base.json
├── docker-compose.yml             unchanged
├── pnpm-workspace.yaml            packages: [apps/*, packages/*]
├── package.json                   root scripts + packageManager
├── tsconfig.json                  solution file — references only, no files
├── .oxlintrc.json
├── .env.example                   new
├── AGENTS.md / CLAUDE.md / README.md
└── docs/
```

Root `lib/` and `modules/` cease to exist. Root `prisma/` moves into `packages/db`.

## 4. Package boundaries

The load-bearing rule:

> **`apps/web` must never depend on `@ticketing/db`.**

If the frontend can reach Prisma, this is a monorepo-shaped monolith rather than a separated
backend. This is enforced by `apps/web/package.json` simply not listing it, and is the first
thing to check in review.

```
apps/web  ──▶ @ticketing/common ◀── apps/api ──▶ @ticketing/db
                (zod + DTOs)                       (prisma)

all four ──▶ @ticketing/config   (tsconfig / lint bases, devDependency)
```

### `@ticketing/common`

The wire contract and nothing else. Depends only on `zod`. Must contain no Node built-ins and
no Prisma types, so it stays safe inside a browser bundle.

| Export | Purpose |
|---|---|
| `loginSchema` | `{ email, password }`, with length caps (closes BASELINE §7.4) |
| `registerSchema` | `{ email, password, firstName, lastName }` |
| `SessionUser` | `{ id, email, firstName, lastName, roles, status }` — the **only** user shape crossing the wire |
| `ApiErrorCode` | shared error discriminants |

`SessionUser` deliberately has no `passwordHash` field, so BASELINE §7.2 cannot regress —
the type makes it unrepresentable.

### `@ticketing/db`

Owns the schema, all migrations, the seed, and the client singleton. Consumed by `apps/api` only.

- Generator `output` changes from `../app/generated/prisma` to `../src/generated/prisma`, and
  **gains `moduleFormat = "esm"` + `importFileExtension = "js"`**. This is mandatory, not
  cosmetic: the `prisma-client` generator emits TypeScript *source*, which `packages/db` must
  compile. By default it emits extensionless relative imports (`from "./enums"`), and `tsc`
  does not rewrite import specifiers — so the emitted JS would fail to resolve under Node ESM.
  With `importFileExtension = "js"` it emits `from "./enums.js"` and the output runs.
  Verified end to end: generate → `tsc --build` (nodenext, composite) → `node` loads `dist/`,
  constructs `PrismaClient`, and resolves the enums.
- Note for anyone editing the schema: Prisma 7 **rejects** `url` inside the `datasource` block
  (`P1012`). The connection URL lives only in `prisma.config.ts`.
- `src/client.ts` is today's `lib/prisma.ts`, with its `@/lib/env` import replaced by a
  `DATABASE_URL` argument — the package must not own env validation, because the app does.
- `src/index.ts` re-exports `prisma` plus the model types and enums `apps/api` needs
  (`UserRole`, `UserStatus`).
- `build` = `prisma generate && tsc --build`. The generate step must come first or the
  compile has nothing to typecheck against.

### `@ticketing/config`

Non-building leaf, consumed as a devDependency. Referenced as
`"extends": "@ticketing/config/tsconfig/node.json"`.

| File | Consumers |
|---|---|
| `tsconfig/base.json` | shared by all — `strict`, ES2022, `esModuleInterop`, `skipLibCheck` |
| `tsconfig/node.json` | `api`, `db`, `common` — `module: nodenext`, plus the emit settings that make project references work: `composite`, `declaration`, `declarationMap` |
| `tsconfig/next.json` | `web` — `jsx: react-jsx`, `moduleResolution: bundler`, `noEmit`, the `next` plugin |
| `oxlint/base.json` | all |

## 5. Build, dev, typecheck, lint

Every package declares the same four scripts so any single one is buildable in isolation via
`pnpm --filter @ticketing/<name> build`.

| Task | `common` / `db` | `api` | `web` |
|---|---|---|---|
| `build` | `tsc --build` (db: `prisma generate` first) | `tsc --build` → `dist/` | `next build` |
| `typecheck` | `tsc --noEmit` | `tsc --noEmit` | `tsc --noEmit` |
| `lint` | `oxlint` | `oxlint` | `oxlint` |
| `dev` | `tsc -b --watch` | `tsx watch src/index.ts` | `next dev` |
| `start` | — | `node dist/index.js` | `next start` |

Root scripts:

```
build      pnpm -r build
dev        pnpm -r --parallel dev
typecheck  pnpm -r typecheck
lint       pnpm -r lint
db:generate / db:migrate / db:seed   → pnpm --filter @ticketing/db <script>
```

Ordering comes from two independent mechanisms that must agree: pnpm resolves script order
topologically from `workspace:*` dependencies, and `tsc --build` resolves compile order from
`references` in each `tsconfig.json`. Every `workspace:*` dependency needs a matching
`references` entry.

The root `tsconfig.json` is a solution file — `"files": []` plus `references` to the three
`tsc`-built projects (`common`, `db`, `api`) — so `tsc --build` at the root compiles the
TypeScript half of the workspace in one command. `web` is excluded because it is built by
`next build`, and `config` is excluded because it emits nothing.

Verified on 7.0.2: `composite: true` and `noEmit` coexist without error, both on the CLI and
in `tsconfig.json`, so `tsc --noEmit` is a valid typecheck for the composite packages.

## 6. TypeScript 7 accommodations (consequences of D4)

Three contained consequences:

1. **`apps/web/next.config.ts` sets `typescript: { ignoreBuildErrors: true }`.**
   Next 16's post-compile typecheck cannot load TS 7 and fails the build otherwise
   (BASELINE §3). Turbopack compilation itself is unaffected.
   **Accepted cost:** a type error no longer fails `next build`. `pnpm typecheck` becomes a
   mandatory, independent CI gate. This is a real guardrail removed, not a neutral swap.
2. **eslint is removed entirely** — `eslint`, `eslint-config-next`, `eslint.config.mjs`.
   `.oxlintrc.json` + `oxlint` replace them.
   **Accepted cost:** Next-specific lint rules are reduced to the subset oxlint's Next plugin
   implements.
3. **Packages compile with `composite: true` + `declaration: true`**, which is what makes
   `tsc --build` order them. Verified on 7.0.2.

If TS 7 later becomes supportable by Next and typescript-eslint, reverting items 1 and 2 is
independent of the monorepo structure.

## 7. Auth

### Session mechanics

On login: generate `crypto.randomBytes(32).toString("base64url")`, insert a `Session` row
(`sessionToken`, `userId`, `expires` = now + 30d), set cookie:

```
name      ticketing_session
httpOnly  true
sameSite  lax
secure    NODE_ENV === "production"
path      /
maxAge    30d
```

`localhost:3000` → `localhost:4000` is **same-site** — ports do not participate in SameSite —
so `lax` works in development. `@fastify/cors` runs with `credentials: true` against a
`WEB_ORIGIN` allowlist; the browser requires an explicit origin, never `*`, when credentials
are sent.

### Routes

| Method | Path | Behaviour |
|---|---|---|
| `POST` | `/auth/register` | `registerSchema` → argon2 hash → `201 { user: SessionUser }` |
| `POST` | `/auth/login` | `loginSchema` → verify → create session → set cookie → `200 { user }` |
| `POST` | `/auth/logout` | delete `Session` row, clear cookie → `204` |
| `GET` | `/auth/session` | cookie → `Session` join `User` → `200 { user }` or `401` |
| `GET` | `/health` | `200 { ok: true }` |

### Fixes folded into the rewrite

The service is being rewritten to drop its next-auth coupling, so the cheap findings from
BASELINE §7 are addressed in the same pass rather than left as known-broken code:

| Finding | Fix |
|---|---|
| §7.1 credentials sign-in impossible under database strategy | Closed by construction — next-auth is gone |
| §7.2 full user row incl. `passwordHash` returned | Prisma `select` projection → `SessionUser` |
| §7.3 `SUSPENDED` never checked | Rejected at login and at session resolution |
| §7.4 no input validation | `loginSchema` / `registerSchema` with length caps |
| §7.5 `argon2.verify` unguarded | wrapped, malformed hash → failed login, not a 500 |
| §7.6 user-enumeration timing | dummy verify against a fixed hash on the miss path |
| §7.10 `SESSION_SECRET` unvalidated | added to `apps/api/src/env.ts` |

Deleted: `app/api/auth/[...nextauth]/route.ts`, `modules/auth/auth.config.ts`, and the
`next-auth` + `@auth/prisma-adapter` dependencies. The `Account`, `VerificationToken`, and
`Authenticator` models stay in the schema, unused, reserved for OAuth later.

## 8. Web → API integration

`apps/web/src/lib/api.ts` wraps `fetch` with `credentials: "include"` and a
`NEXT_PUBLIC_API_URL` base, returning types parsed from `@ticketing/common` schemas.
`app/page.tsx` keeps its current Hello World content — building UI is not in this scope.

## 9. Tooling repairs (forced by the conversion)

- `pnpm-workspace.yaml` gains a real `packages:` list. Without it pnpm 9 refuses to run **any**
  command in this directory (BASELINE §5).
- Root `package.json` pins `"packageManager": "pnpm@11.22.0"` (corepack 0.34.6 is present).
  The existing `allowBuilds:` map is a **pnpm 11** field, so pinning 11 makes the current file
  valid as written rather than needing translation. `argon2` and `@prisma/engines` genuinely
  need build scripts, so the allowlist carries forward untouched.
  **Fallback if corepack is uncooperative:** stay on pnpm 9, add `packages:`, drop
  `allowBuilds` (pnpm 9 runs build scripts by default). Either way the check is behavioural,
  not textual: after install, `argon2` must load natively.
- `.env.example` is added — `DATABASE_URL`, `SESSION_SECRET`, `WEB_ORIGIN`,
  `NEXT_PUBLIC_API_URL`, `REDIS_URL`. A fresh clone currently cannot run anything (BASELINE §1).
- `.gitignore` updated: `app/generated/prisma` → `packages/db/src/generated`, plus `dist/`.
- `docker-compose.yml` is unchanged.
- Root `tsconfig.tsbuildinfo` (a stale 292KB artifact) is deleted; `*.tsbuildinfo` is already ignored.

## 10. Out of scope

Named explicitly so they are not silently absorbed:

- **Rate limiting.** `lib/redis.ts` is empty and is deleted rather than moved. BASELINE §7.7 stands.
- **OAuth providers.** Schema is ready; no code.
- **Tests.** There are none today; adding a runner was considered and deliberately excluded.
- **Razorpay / payments.** BASELINE §7.9 stands.
- **Tenant-isolation enforcement.** CODEBASE_MAP §3 notes the first data route sets the
  precedent for the whole system. That deserves its own design, not a side effect of this move.
- **UI work.** `apps/web` keeps its Hello World page.

## 11. Risks

| Risk | Mitigation |
|---|---|
| ~~`tsconfig` `extends` from a workspace package under TS 7~~ | **Retired** — verified working on 7.0.2: a project extending `@probe/config/tsconfig/node.json` built correctly through `tsc --build` |
| corepack/pnpm 10 pin fails on this machine | Documented fallback in §9 |
| `prisma generate` output path change breaks imports | Single generator `output` line; all consumers go through `@ticketing/db` |
| Turbopack auto-transpiles workspace packages, so `web` may silently consume **source** rather than `dist` | Acceptable for `common` (it is TS-source-safe); the `db` boundary rule prevents the dangerous case |
| Losing `next build`'s typecheck lets type errors reach production | `pnpm typecheck` as a required CI gate |

## 12. Done when

From a clean clone:

```
pnpm install
pnpm db:generate
pnpm -r build          # web + api + common + db, exit 0 (config has no build step)
pnpm -r typecheck      # exit 0
pnpm -r lint           # exit 0
```

plus:

- `pnpm --filter @ticketing/api build` succeeds on its own (proves independent buildability)
- `pnpm --filter @ticketing/web build` succeeds on its own
- `pnpm dev` boots Next on :3000 and Fastify on :4000 together
- a scripted round-trip against the running API passes:
  `register → login → GET /auth/session → logout → GET /auth/session returns 401`
- `apps/web/package.json` does not list `@ticketing/db`
