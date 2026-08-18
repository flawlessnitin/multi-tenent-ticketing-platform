# Codebase Map

_Generated 2026-08-09 from commit `a0e1c7d` (branch `main`, working tree clean)._

## 1. Repo shape

**Not a monorepo.** There is no `apps/` or `packages/` directory, no Turborepo/Nx config,
and `pnpm-workspace.yaml` declares no `packages:` field (see BASELINE_STATUS §Lint/Tooling —
this actually breaks pnpm). It is a single Next.js App Router application at the repo root.

All 31 tracked files:

```
AGENTS.md, CLAUDE.md, README.md      # docs; CLAUDE.md is just "@AGENTS.md"
app/
  layout.tsx                         # root layout, Geist fonts, Tailwind
  page.tsx                           # "Hello World!"
  globals.css
  api/auth/[...nextauth]/route.ts    # the ONLY API route in the repo
  generated/prisma/                  # gitignored — Prisma client output target
lib/
  env.ts                             # zod env validation (throws at import)
  prisma.ts                          # PrismaClient singleton (HMR-safe)
  redis.ts                           # EMPTY FILE (0 bytes)
modules/
  auth/
    auth.config.ts                   # NextAuthOptions
    auth.service.ts                  # authenticateUser / hashPassword / verifyPassword
    auth.types.ts                    # EMPTY FILE
    auth.validation.ts               # EMPTY FILE
    index.ts                         # EMPTY FILE
prisma/
  schema.prisma                      # 11 models
  seed.ts                            # 3 seed users
  migrations/                        # 3 migrations
docker-compose.yml                   # postgres:17 + redis:8-alpine
eslint.config.mjs, next.config.ts, postcss.config.mjs, prisma.config.ts, tsconfig.json
package.json, pnpm-lock.yaml, pnpm-workspace.yaml
```

**Entry points**

| Entry | File |
|---|---|
| Web root | `app/page.tsx` → `app/layout.tsx` |
| HTTP API (all of it) | `app/api/auth/[...nextauth]/route.ts` |
| DB client | `lib/prisma.ts` |
| Config gate | `lib/env.ts` (imported by `lib/prisma.ts`, so it runs on any DB path) |
| Seed | `prisma/seed.ts` (via `prisma.config.ts` → `tsx prisma/seed.ts`) |

## 2. Actual stack in use

Versions are what is **installed in `node_modules`**, not just the range in `package.json`.

| Concern | Actual |
|---|---|
| Framework | Next.js **16.2.10**, App Router, **Turbopack** build (default in 16) |
| UI | React **19.2.4**, Tailwind CSS **4.3.2** via `@tailwindcss/postcss` (no `tailwind.config` file — v4 CSS-first) |
| Language | TypeScript **7.0.2** (the native/Go compiler line), `strict: true`, target ES2017, `@/*` → repo root |
| ORM | Prisma **7.8.0**, `provider = "prisma-client"` (new generator), output `app/generated/prisma` |
| DB driver | `@prisma/adapter-pg` 7.8.0 over `pg` 8.22 — driver adapter, not the Rust engine path |
| Database | PostgreSQL 17 (docker-compose, `ticketing` db, `postgres/postgres`) |
| Auth | **next-auth v4.24.14** (v4, *not* Auth.js v5) + `@auth/prisma-adapter` 2.11.2 |
| Password hashing | `argon2` 0.44.0 (native module) |
| Validation | zod **4.4.3** (used only in `lib/env.ts`) |
| Cache/queue | Redis 8 container is defined in docker-compose; **no client, no code** — `lib/redis.ts` is empty. No queue library at all. |
| Package manager | pnpm, `lockfileVersion: '9.0'`; installed CLI is pnpm **9.15.9** |
| Monorepo tool | none |
| Tests | **none** — no test files, no runner, no `test` script |
| Payments | Razorpay is in the README and the schema (`PaymentGateway` enum, `gatewaySignature`), but **no payment code exists** |

`package.json` scripts: `dev`, `build`, `start`, `lint`. No `typecheck`, no `test`, no `db:*` scripts.

## 3. Multi-tenancy: what actually exists

**There is no tenant model and no tenant isolation mechanism in this codebase.**
"Multi-tenant" is currently a design goal in the README, not an implemented pattern.
Concretely, searching the whole source tree (`prisma/`, `lib/`, `modules/`, `app/` excluding
generated code) for `tenant`, `organization`, `row level`, `policy` returns **zero matches**.

What is there instead is **ownership columns** — the seed of a shared-schema, discriminator-
column model, but with nothing enforcing it:

```prisma
// prisma/schema.prisma — Event
  organizerId String
  organizer   User   @relation("OrganizerEvents", fields: [organizerId], references: [id], onDelete: Restrict)
  @@index([organizerId])
```

```prisma
// prisma/schema.prisma — Order
  // Ownership
  customerId String
  customer User @relation("CustomerOrders", fields: [customerId], references: [id], onDelete: Restrict)
  @@index([customerId])
```

```prisma
// prisma/schema.prisma — Ticket
  // Ownership
  userId String
  user   User   @relation(fields: [userId], references: [id], onDelete: Restrict)
```

Tenancy is therefore **transitive and implicit**: a `Ticket`'s owning organizer is only
reachable via `Ticket → TicketType → Event.organizerId`. There is no `eventId` or
`organizerId` denormalized onto `Order`, `OrderItem`, `Ticket`, or `Payment`, so any future
"does this organizer own this ticket?" check requires a join chain.

Checked and **absent**:

- No `middleware.ts` anywhere (root, `app/`, `src/`) — no request-level tenant resolution.
- No Postgres RLS: the three migration SQL files contain no `ENABLE ROW LEVEL SECURITY`,
  no `CREATE POLICY`, no `SET app.current_tenant`.
- No schema-per-tenant or database-per-tenant: one `datasource db` block, one connection string.
- No Prisma Client Extension / `$extends` / middleware doing automatic query scoping —
  `lib/prisma.ts` is a bare client:

```ts
export const prisma =
    globalForPrisma.prisma ??
    new PrismaClient({
        adapter: new PrismaPg({ connectionString: env.DATABASE_URL }),
    });
```

- No subdomain/path tenant routing — the only route group is `app/api/auth/[...nextauth]`.

The closest thing to an authorization primitive is `UserRole[]` on `User`
(`ADMIN | ORGANIZER | CUSTOMER`) — note it is an **array**, so a user can hold several roles
simultaneously. Nothing in the code reads `roles` yet except the seed.

## 4. Data model (11 models)

`User`, `Account`, `Session`, `VerificationToken`, `Authenticator` (Auth.js set)
· `Event` → `TicketType` → `OrderItem` → `Ticket` · `Order` → `Payment`.

Notable choices:
- UUID string PKs everywhere (`@default(uuid())`).
- Money as `Decimal @db.Decimal(10, 2)` consistently (`TicketType.price`,
  `Order.totalAmount`, `OrderItem.unitPrice/subtotal`, `Payment.amount`).
- Explicit `@@map` to snake_case table names on every model; **column** `@map` is applied only
  to some fields (see Inconsistencies).
- Delete semantics are deliberate: `Cascade` for owned children (Account/Session/Authenticator
  → User, TicketType → Event, OrderItem → Order, Payment → Order), `Restrict` for
  financially significant links (Event → organizer, Order → customer, Ticket → user/ticketType).
- `TicketType` has `totalCapacity` but no `sold`/`reserved` counter — inventory decrement
  strategy is undecided.
- `Payment` stores `gatewaySignature` (Razorpay HMAC) with `@unique` on `gatewayPaymentId`
  and `gatewayOrderId` — idempotency hooks are in place at the schema level.

## 5. Auth flow as currently written

```
POST /api/auth/callback/credentials
  → app/api/auth/[...nextauth]/route.ts        (NextAuth(authOptions), GET+POST)
  → modules/auth/auth.config.ts                CredentialsProvider.authorize()
  → modules/auth/auth.service.ts               authenticateUser(email, password)
      prisma.user.findUnique({ where: { email } })
      → null if no user
      → null if !user.passwordHash
      → argon2.verify(user.passwordHash, password)   [via verifyPassword]
      → returns the FULL user row
```

`authOptions` sets only `adapter` and `providers`. No `session`, `callbacks`, `pages`,
`secret`, or `jwt` config. No OAuth providers are wired despite the README listing
Google/GitHub. No registration/signup route exists.

## 6. Conventions inferable from the existing code

**Structure — folder-per-feature under `modules/`, layer-based inside it.**
`modules/<feature>/<feature>.<layer>.ts` with layers `config | service | types | validation`
plus a barrel `index.ts`. Only `auth` exists, and only `config` + `service` have content;
`types`, `validation`, and `index` are empty placeholders — i.e. the convention is declared
by filenames, not yet by code. Shared infra lives in `lib/` as one file per concern.

**Naming.** camelCase in TS and in Prisma model fields; PascalCase models and React
components; SCREAMING_SNAKE enum members; snake_case DB tables/columns via `@map`/`@@map`;
kebab/dot filenames (`auth.service.ts`).

**Imports.** `@/`-absolute for cross-directory (`@/lib/prisma`, `@/modules/auth/auth.service`),
relative for same-directory (`./env`). `prisma/seed.ts` mixes both — see Inconsistencies.

**Service layer.** Plain exported `async function`s taking primitives, returning domain
objects or `null`. No classes, no DI, no repository layer — services call `prisma` directly.

**Error handling.** There is essentially no established pattern yet. Three different
behaviours exist across four files:
- `lib/env.ts` — `console.error` the formatted zod error, then `throw new Error(...)` at
  module import time (fail-fast, crashes the process).
- `modules/auth/auth.service.ts` — return `null` for every failure, no distinction between
  "no such user", "OAuth-only user", and "wrong password" (good for auth, deliberate or not).
  `argon2.verify` throwing on a malformed hash is **not** caught.
- `prisma/seed.ts` — `.catch(console.error + process.exit(1)).finally($disconnect)`.
- No route handler has ever returned an error response, so there is **no API error shape**
  (no `{ error: ... }` envelope, no status-code convention) to follow yet.

**API route shape.** One data point only: `app/api/auth/[...nextauth]/route.ts` exports
`{ handler as GET, handler as POST }`. No hand-written route handler exists, so the
request-parsing / validation / response conventions for this project are still unwritten.

**Comments.** Prisma schema uses `// SECTION` banner comments and grouped field comments
(`// Identity`, `// Ownership`, `// Audit`). TS files are near-comment-free apart from
one-line rationale comments (`// Prevent multiple Prisma Client instances during development (HMR)`).

**Formatting.** Inconsistent and unenforced — no Prettier config, no `format` script.
`lib/*.ts` and `prisma/seed.ts` use 4-space indent; `modules/auth/*.ts` and `app/*.tsx` use
2-space; `app/page.tsx` uses tabs. `auth.config.ts` mixes 4-space and 2-space **within one
object literal**.

## 7. Inconsistencies worth flagging

1. **Indentation/formatting is three different styles** (4-space, 2-space, tabs) with no
   Prettier and no editorconfig. `modules/auth/auth.config.ts` lines 6–7 switch mid-object.
2. **`@map` on columns is applied unevenly.** `Account`, `Session`, `Authenticator`, and
   `User.passwordHash` map to snake_case columns, but `Event.organizerId`, `Order.customerId`,
   `TicketType.eventId`, `OrderItem.orderId/ticketTypeId`, `Ticket.userId/ticketTypeId/orderItemId`,
   and `Payment.orderId` do **not** — so the physical schema has both `user_id` and `userId`
   columns across tables. `Payment.gatewaySignature` is mapped but `gatewayPaymentId` is not.
3. **Two ways to import generated Prisma types in the same file.** `prisma/seed.ts`:
   ```ts
   import { PrismaClient } from "@/app/generated/prisma/client";
   import { UserRole, UserStatus } from "../app/generated/prisma/enums";
   ```
4. **Two ways to construct a Prisma client.** `lib/prisma.ts` reads the validated
   `env.DATABASE_URL` and guards against HMR duplication; `prisma/seed.ts` builds its own
   client straight from `process.env.DATABASE_URL`, bypassing `lib/env.ts` entirely.
5. **Two argon2 import styles.** `prisma/seed.ts` uses `import argon2 from "argon2"` +
   `argon2.hash`; `auth.service.ts` uses `import { verify, hash } from "argon2"`.
6. **`verifyPassword(password, hash)` shadows the imported `hash` function** in
   `auth.service.ts` — legal, but the parameter name collides with the argon2 import in the
   same module.
7. **Env var naming disagrees with the auth library.** README documents `AUTH_SECRET` /
   `AUTH_URL` (Auth.js **v5** names) while the installed library is next-auth **v4**, which
   reads `NEXTAUTH_URL` for origin detection (`node_modules/next-auth/utils/detect-origin.js`)
   — `AUTH_URL` is ignored. `AUTH_SECRET` happens to work as a v4 fallback.
8. **`lib/env.ts` validates only three vars** (`DATABASE_URL`, `NODE_ENV`, `PORT`) and none of
   the auth or Redis vars the README says are required, so the "env is validated" guarantee is
   partial. It also uses the zod-3 style `z.string().url()` on zod 4, where `z.url()` is the
   current form.
9. **Empty placeholder files** (`lib/redis.ts`, `modules/auth/auth.types.ts`,
   `auth.validation.ts`, `modules/auth/index.ts`) advertise a structure that does not exist yet;
   `modules/auth/index.ts` being empty means the barrel convention is not actually usable —
   consumers import deep paths (`@/modules/auth/auth.service`).
10. **README overstates the implemented surface** (OAuth providers, RBAC, session management,
    Razorpay, QR, check-in are all listed under "Features" but none exist in code). The
    Roadmap section is the accurate one.
