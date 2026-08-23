# Baseline Status

_Measured 2026-08-09 on commit `a0e1c7d` (`main`, clean working tree), Windows 11,
Node v24.14.0, pnpm 9.15.9. All output below is verbatim from actual runs._

## Summary

| Check | Command | Result |
|---|---|---|
| Install | (already installed) | ✅ `node_modules` present |
| Prisma generate | `npx prisma generate` | ❌ fails without `DATABASE_URL` in env / `.env` |
| Typecheck | `npx tsc --noEmit` | ❌ from a clean checkout · ✅ after `prisma generate` |
| Build | `npx next build` | ❌ **fails even after generate** — Next 16 rejects TypeScript 7 |
| Lint | `npx eslint` (`pnpm lint`) | ❌ crashes — typescript-eslint 8 incompatible with TypeScript 7 |
| Tests | — | ⚪ **no tests exist** (no runner, no test files, no `test` script) |
| pnpm CLI in-repo | `pnpm <anything>` | ❌ `packages field missing or empty` |

**Nothing in this repo currently builds or lints from a clean checkout.** Three independent
blockers, all in tooling rather than application code. The application code itself typechecks
cleanly once the Prisma client is generated.

---

## 1. Blocker: no `.env`, and `prisma generate` requires it

There is no `.env` in the repo or on disk (`.env*` is gitignored, and none exists locally).
`prisma.config.ts` resolves the datasource eagerly via `env("DATABASE_URL")`, so *every*
Prisma CLI command fails before doing anything:

```
$ npx prisma generate
Failed to load config file "C:\...\multi-tenant-ticketing-platform" as a TypeScript/JavaScript module.
Error: PrismaConfigEnvError: Cannot resolve environment variable: DATABASE_URL.
EXIT=1
```

Because `app/generated/prisma/` is gitignored and only produced by `prisma generate`, a fresh
clone cannot typecheck or build until this is resolved. There is no `.env.example` to copy from —
the only record of required vars is the README.

## 2. Typecheck

**Clean checkout (no generated Prisma client):**

```
$ npx tsc --noEmit
lib/prisma.ts(1,30): error TS2307: Cannot find module '@/app/generated/prisma/client' or its corresponding type declarations.
prisma/seed.ts(3,30): error TS2307: Cannot find module '@/app/generated/prisma/client' or its corresponding type declarations.
prisma/seed.ts(4,38): error TS2307: Cannot find module '../app/generated/prisma/enums' or its corresponding type declarations.
EXIT=1
```

**After supplying `DATABASE_URL` and running `prisma generate`:**

```
$ DATABASE_URL=postgresql://postgres:postgres@localhost:5432/ticketing npx prisma generate
Loaded Prisma config from prisma.config.ts.
Prisma schema loaded from prisma\schema.prisma.
✔ Generated Prisma Client (7.8.0) to .\app\generated\prisma in 161ms
GEN_EXIT=0

$ npx tsc --noEmit
TSC_EXIT=0
```

✅ **The source typechecks clean.** All three errors are the missing generated client, not
authored code. (Note `DATABASE_URL` was passed as a process env var only — no file was written,
and no tracked file was modified. `prisma generate` did create the gitignored
`app/generated/prisma/` directory; `git status` is still clean.)

There is no `typecheck` script in `package.json`.

## 3. Build — fails on the TypeScript 7 upgrade

```
$ DATABASE_URL=... npx next build
▲ Next.js 16.2.10 (Turbopack)
  Creating an optimized production build ...
✓ Compiled successfully in 3.4s
  Running TypeScript ...
It looks like you're trying to use TypeScript but do not have the required package(s) installed.
Installing dependencies

Installing devDependencies (pnpm):
- typescript

 ERROR  packages field missing or empty
Failed to install required TypeScript dependencies, please install them manually to continue:
pnpm add --save-exact --save-dev typescript

{ command: 'pnpm add --save-exact --save-dev typescript' }
Next.js build worker exited with code: 1 and signal: null
BUILD_EXIT=1
```

Two distinct faults stacked here:

- **TypeScript 7 is installed but Next 16 can't detect it.** `typescript@7.0.2` (commit `403e49c`
  "typescript version upgrade") resolves to `node_modules/.pnpm/typescript@7.0.2/.../lib/version.cjs`
  and exports a completely different surface (`.`, `./unstable/sync`, `./unstable/ast`, …) than the
  TS 5 compiler API Next's type-check step probes for. Turbopack **compiles fine** — only the
  post-compile `Running TypeScript ...` step fails.
- **The auto-install fallback then fails too**, for the reason in §5.

Workaround if a green build is needed today: `next build --no-lint` does not skip this; the type
check is skipped only via `typescript.ignoreBuildErrors: true` in `next.config.ts`, or by pinning
`typescript@^5`. Recommend pinning back to TypeScript 5 — `tsc --noEmit` passing is not the same
check Next runs.

## 4. Lint — crashes

```
$ npx eslint
Oops! Something went wrong! :(
ESLint: 9.39.4

TypeError: Cannot read properties of undefined (reading 'Cjs')
    at Object.<anonymous> (node_modules\.pnpm\@typescript-eslint+typescript-estree@8.62.1_typescript@7.0.2\node_modules\@typescript-eslint\typescript-estree\dist\create-program\shared.js:59:18)
    ...
EXIT=2
```

Same root cause as §3: `@typescript-eslint/typescript-estree@8.62.1` (pulled in transitively by
`eslint-config-next@16.2.10`) reads `ts.ModuleKind.Cjs` off the TypeScript 7 API surface, which
does not expose it. Zero files are actually linted — the crash happens at rule-loading time.

## 5. pnpm is unusable inside the repo

```
$ pnpm --version        # inside the repo
 ERROR  packages field missing or empty
For help, run: pnpm help

$ pnpm --version        # outside the repo
9.15.9
```

`pnpm-workspace.yaml` contains only an `allowBuilds:` block (a pnpm **10** field) and no
`packages:` key. The installed pnpm is **9.15.9**, which requires `packages:` in any
`pnpm-workspace.yaml` it finds. Consequences: `pnpm dev`, `pnpm build`, `pnpm lint`,
`pnpm install` all fail in this directory, and Next's auto-install fallback in §3 fails with it.
`pnpm-lock.yaml` is `lockfileVersion: '9.0'`, consistent with pnpm 9.

Fix is one of: upgrade to pnpm 10, add `packages: []`, or (since this is a single-package repo)
delete `pnpm-workspace.yaml` and move `allowBuilds` handling to the pnpm 10 toolchain.
Note the `allowBuilds` list covers `argon2` and `@prisma/engines`, both of which need build
scripts — so deleting it needs care.

## 6. Tests

**None.** No `*.test.*` / `*.spec.*` files, no `vitest`/`jest`/`playwright` dependency, no `test`
script. There is nothing to run and nothing to regress against. Given §7, the auth path in
particular is currently unverified by anything.

## 7. Security-sensitive findings

These are observations from reading the code, not the output of a scanner.

### 7.1 Credentials sign-in cannot work as configured (verified against `node_modules`)

`modules/auth/auth.config.ts` sets a `PrismaAdapter` **and** a `CredentialsProvider`, with no
`session.strategy`. next-auth v4 defaults the strategy from the adapter:

```js
// node_modules/next-auth/core/init.js:66
strategy: authOptions.adapter ? "database" : "jwt",
```

and then rejects credentials sign-in under a database strategy:

```js
// node_modules/next-auth/core/lib/assert.js:59
return new _errors.UnsupportedStrategy("Signin in with credentials only supported if JWT strategy is enabled");
```

So the current config resolves to `strategy: "database"` and every credentials login will fail.
`session: { strategy: "jwt" }` must be set explicitly. This is a functional bug, but listed here
because it means the auth flow has never actually been exercised end to end.

### 7.2 `authenticateUser` returns the full user row, including `passwordHash`

```ts
// modules/auth/auth.service.ts
export async function authenticateUser(email: string, password: string) {
  const user = await prisma.user.findUnique({ where: { email } });
  ...
  return user;   // includes passwordHash, roles, status, phoneNumber
}
```

Whatever `authorize()` returns is what next-auth feeds into the JWT/session pipeline. Without a
`jwt`/`session` callback that whitelists fields, the argon2 hash and all PII ride into the token
and, depending on callbacks, into the client-visible session. Return an explicit projection
(`select:` on the query, or map to a DTO) instead.

### 7.3 `UserStatus.SUSPENDED` is never checked

The schema has `status UserStatus @default(ACTIVE)` with a `SUSPENDED` value and an
`@@index([status])`, but `authenticateUser` never reads it. A suspended user authenticates
normally today.

### 7.4 No input validation on the credentials path

`modules/auth/auth.validation.ts` is an empty file. `authorize()` does
`if (!credentials) return null;` and passes `credentials.email` / `credentials.password`
straight through — no zod schema, no length cap. An unbounded password string reaches
`argon2.verify`, which is a CPU-bound operation (cheap DoS amplifier). zod is already a
dependency; this is the intended home for it.

### 7.5 `argon2.verify` is unguarded

`verifyPassword` does not catch. argon2 throws on a malformed/foreign hash string (e.g. a bcrypt
hash left over from a migration), which surfaces as a 500 rather than a failed login.

### 7.6 No user enumeration timing defence

`authenticateUser` returns `null` immediately when the user is absent or has no `passwordHash`,
but performs a ~100ms argon2 verify when the user exists. The timing difference reliably
discloses which emails are registered. Standard mitigation is a dummy verify against a fixed hash
on the miss path.

### 7.7 No rate limiting anywhere

No throttling on the credentials endpoint, no lockout counter on `User`. Redis is running in
docker-compose and `lib/redis.ts` is empty — the obvious place for it, unbuilt.

### 7.8 Tenant-scope enforcement: nothing to review yet

There are **no** `organizerId` / `customerId` / `userId` authorization checks anywhere in the
codebase, because no route or service reads those models yet. The only ownership signal is the
FK columns in the schema (see CODEBASE_MAP §3). There is no middleware, no RLS, no Prisma
`$extends` query-scoping layer, and no session→tenant resolution. **Whatever tenant-isolation
pattern gets chosen, it is a greenfield decision — nothing has to be retrofitted.** Corollary:
there is also no established pattern for a new route to copy, so the first data route written
will set the precedent for everything after it.

### 7.9 Webhooks / payments

None implemented. The schema is ready for it — `Payment.gatewaySignature` (Razorpay HMAC),
`@unique` on `gatewayPaymentId` and `gatewayOrderId` (replay/idempotency protection), and a
`PaymentStatus` lifecycle. No webhook route, no signature verification code, no Razorpay SDK
dependency exists yet.

### 7.10 Configuration gaps

- `lib/env.ts` validates only `DATABASE_URL`, `NODE_ENV`, `PORT` — **not** `NEXTAUTH_SECRET`
  / `AUTH_SECRET`. A missing secret is a silent production weakness rather than a boot failure.
- `NODE_ENV` has no default and is `z.enum([...])`, so a bare `node` invocation without
  `NODE_ENV` set throws at import.
- README documents `AUTH_URL`, which next-auth v4 does not read
  (`node_modules/next-auth/utils/detect-origin.js` reads `NEXTAUTH_URL`).
- No `.env.example` committed.
- docker-compose uses `postgres/postgres` with port 5432 published to the host — fine for local
  dev, worth never copying into any deployed compose file.

---

## Recommended order to get to green

1. Add `.env.example` + a local `.env` (`DATABASE_URL`, `NEXTAUTH_SECRET`, `NEXTAUTH_URL`,
   `REDIS_URL`), and extend `lib/env.ts` to cover them.
2. Fix pnpm: pnpm 10, or add `packages:` to `pnpm-workspace.yaml`.
3. Decide on TypeScript 7 vs 5. TS 7 currently breaks both `next build` and `eslint`;
   downgrading to `typescript@^5` fixes both in one move.
4. Add `typecheck` (and eventually `test`) scripts; add a `postinstall: prisma generate` so a
   fresh clone can typecheck.
5. Set `session: { strategy: "jwt" }` and add `jwt`/`session` callbacks that project a minimal
   user (id, email, roles) — this closes §7.1 and §7.2 together.
