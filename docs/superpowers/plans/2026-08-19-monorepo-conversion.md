# Monorepo Conversion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Convert the single-package Next.js app at the repo root into a pnpm workspace where `apps/web`, `apps/api`, and each `packages/*` build, typecheck, and lint independently — with the backend running as a standalone Fastify server that owns authentication.

**Architecture:** Five workspace packages. `apps/web` (Next 16, UI only) and `apps/api` (Fastify, standalone) are the deployables. `packages/common` holds the zod wire contract shared by both; `packages/db` owns Prisma and is consumed by the API alone; `packages/config` ships shared tsconfig/lint bases. Build ordering comes from pnpm's topological script running plus TypeScript project references.

**Tech Stack:** pnpm 11 workspaces · TypeScript 7.0.2 (`tsc --build` project references) · Next.js 16.2.10 + React 19 + Tailwind 4 · Fastify 5 · Prisma 7 (`prisma-client` generator) + PostgreSQL 17 · zod 4 · argon2 · oxlint

**Spec:** `docs/superpowers/specs/2026-08-19-monorepo-conversion-design.md`

## Global Constraints

- **Package manager:** pnpm, pinned via `"packageManager": "pnpm@11.22.0"` in the root `package.json`. `allowBuilds:` is a pnpm 11 field — the existing block carries forward unchanged.
- **TypeScript:** `7.0.2` everywhere. Do **not** upgrade or downgrade it; keeping it is decision D4 in the spec.
- **No eslint.** `typescript@7`'s main entry exports only `{ version, versionMajorMinor }`, and typescript-eslint 8.67.0 (latest) reads `ts.Extension`. `eslint`, `eslint-config-next`, and `eslint.config.mjs` are removed; `oxlint` replaces them.
- **No test runner.** Out of scope per the spec. Every task is verified by executable commands whose expected output is stated. "Expected:" lines are assertions — if actual output differs, stop and report rather than proceeding.
- **Package namespace:** `@ticketing/*`. Internal deps use `workspace:*`.
- **Module setting:** `packages/*` and `apps/api` compile with `module: nodenext` and therefore **require `.js` extensions on relative imports** in source (`./env.js`, not `./env`). `apps/web` uses `moduleResolution: bundler` and does not.
- **The boundary rule:** `apps/web` must never depend on `@ticketing/db`. Asserted in Task 8.
- **Prisma 7:** `url` is forbidden inside the `datasource` block (error `P1012`). The connection URL lives only in `prisma.config.ts`.
- **Commits:** one per task, conventional-commit style. Do not add Claude co-author trailers.
- **Environment:** a local `.env` with a real `DATABASE_URL` is required from Task 4 onward. `docker compose up -d` must be running for migrate/seed and the Task 6 round-trip.
- **Shell:** commands are written for a POSIX shell — use the Bash tool / Git Bash, not PowerShell. The `VAR=value cmd` prefix form (Task 5 Step 8) has no PowerShell equivalent.
- **The repo is intentionally broken between Tasks 1 and 7.** Task 1 empties the root manifest while `app/`, `lib/`, and `modules/` still exist and still import those dependencies. Nothing is expected to build until each directory reaches its new home. Only the per-task "Expected:" checks are meaningful in between — do not run a repo-wide build and treat its failure as a regression.

### Deviations from the spec

Three places where this plan deliberately departs from the design doc. Each is a simplification, not a scope change:

| Spec says | Plan does | Why |
|---|---|---|
| `apps/api/src/plugins/cors.ts` and `plugins/cookie.ts` | Registers both inline in `src/index.ts` | Two `app.register(...)` lines do not need their own modules. Extract them when they grow options worth naming. |
| `apps/web/src/env.ts` validating `NEXT_PUBLIC_API_URL` | Reads it inline in `src/lib/api.ts` with a localhost fallback | `NEXT_PUBLIC_*` values are inlined at build time, so runtime zod validation of them buys nothing. The server-side env gate that matters lives in `apps/api/src/env.ts`. |
| `packages/config/oxlint/base.json` | A single `.oxlintrc.json` at the repo root | One config, referenced explicitly by each package's lint script via `-c ../../.oxlintrc.json`. oxlint does not search parent directories, so a shared file only works if it is named directly. |

## Pre-flight

Everything below was verified against this repo before the plan was written. Do not re-litigate these; they are settled:

| Claim | Status |
|---|---|
| `tsc@7.0.2` emits `.js` + `.d.ts` + maps with `composite: true` | verified |
| `tsc --build` orders workspace project references correctly, incrementally | verified |
| `composite: true` and `noEmit` coexist under TS 7 (so `tsc --noEmit` is a valid typecheck) | verified |
| `"extends": "@pkg/config/tsconfig/node.json"` resolves from a workspace package | verified |
| `oxlint@1.79.0` runs clean on the current source | verified |
| Prisma generator with `importFileExtension = "js"` emits resolvable ESM; output compiles and **runs** in Node | verified |
| `argon2.verify` throws `TypeError` on a malformed hash | verified |
| zod 4: `z.string().trim().toLowerCase().pipe(z.email().max(255))` normalizes and rejects correctly | verified |

**Known bug to fix while porting (not in the original spec):** the current `modules/auth/auth.service.ts` calls `verify(password, hash)`, but argon2's signature is `verify(digest, plain)` — the arguments are reversed. This is an additional reason credentials login has never worked. Task 6 fixes it.

---

### Task 1: Workspace skeleton and tooling repair

Nothing in this repo can run `pnpm` today (`pnpm-workspace.yaml` has no `packages:` key). This task makes the workspace real and leaves every later task able to use pnpm. No source moves yet.

**Files:**
- Modify: `pnpm-workspace.yaml`
- Modify: `package.json`
- Create: `.oxlintrc.json`
- Create: `.env.example`
- Modify: `.gitignore`
- Delete: `tsconfig.tsbuildinfo`, `eslint.config.mjs`

- [ ] **Step 1: Confirm the current breakage, so the fix is provably a fix**

```bash
pnpm --version
```

Expected: `ERROR  packages field missing or empty`. If it prints a version instead, the repo state differs from the plan's baseline — stop and report.

- [ ] **Step 2: Give the workspace a real `packages:` list**

Replace `pnpm-workspace.yaml` entirely:

```yaml
packages:
  - "apps/*"
  - "packages/*"

allowBuilds:
  '@prisma/engines': true
  argon2: true
  esbuild: true
  prisma: true
  sharp: true
  unrs-resolver: true
```

- [ ] **Step 3: Rewrite the root `package.json` as a workspace root**

```json
{
  "name": "multi-tenant-ticketing-platform",
  "version": "0.1.0",
  "private": true,
  "packageManager": "pnpm@11.22.0",
  "scripts": {
    "build": "pnpm -r build",
    "dev": "pnpm -r --parallel dev",
    "typecheck": "pnpm -r typecheck",
    "lint": "oxlint",
    "db:generate": "pnpm --filter @ticketing/db db:generate",
    "db:migrate": "pnpm --filter @ticketing/db db:migrate",
    "db:seed": "pnpm --filter @ticketing/db db:seed"
  },
  "devDependencies": {
    "oxlint": "^1.79.0",
    "typescript": "^7.0.2"
  }
}
```

Every runtime dependency has moved out of the root — they get redeclared by the package that actually imports them, in Tasks 3–7.

- [ ] **Step 4: Add the oxlint config**

Create `.oxlintrc.json`:

```json
{
  "plugins": ["typescript", "unicorn", "react", "nextjs"],
  "categories": {
    "correctness": "error"
  },
  "ignorePatterns": [
    "**/node_modules/**",
    "**/dist/**",
    "**/.next/**",
    "**/src/generated/**"
  ]
}
```

- [ ] **Step 5: Add `.env.example`**

A fresh clone currently cannot run anything because nothing records the required variables. Create `.env.example`:

```bash
# Postgres — matches docker-compose.yml
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/ticketing

# API — must be at least 32 characters. Generate with:
#   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
SESSION_SECRET=replace-me-with-at-least-32-random-characters

# Browser origin allowed to send credentialed requests to the API
WEB_ORIGIN=http://localhost:3000

# Web — where the browser reaches the API
NEXT_PUBLIC_API_URL=http://localhost:4000

# Reserved: rate limiting is not implemented yet
REDIS_URL=redis://localhost:6379
```

- [ ] **Step 6: Update `.gitignore` for the new layout**

Replace the final line `/app/generated/prisma` with:

```gitignore
# generated Prisma client
packages/db/src/generated

# build output
dist/
```

- [ ] **Step 7: Delete the dead tooling files**

```bash
git rm -f eslint.config.mjs
rm -f tsconfig.tsbuildinfo
```

`eslint.config.mjs` cannot load under TS 7 (verified). `tsconfig.tsbuildinfo` is a stale 292KB artifact that is already gitignored.

- [ ] **Step 8: Install and verify pnpm now works**

```bash
pnpm install
```

Expected: install completes. `pnpm --version` now prints `11.22.0` (corepack honours the `packageManager` pin).

- [ ] **Step 9: Verify pnpm recognises the workspace**

```bash
pnpm --version
pnpm ls --depth -1
```

Expected: `11.22.0`, and no `packages field missing or empty` error. The workspace globs match nothing yet — that is correct at this point, since `apps/` and `packages/` do not exist until Task 2.

Note: the native-build check for `allowBuilds` happens in **Task 4 Step 10**, not here. Step 3 removed `argon2` from the root manifest, so it is intentionally unresolvable from the root until `packages/db` declares it.

- [ ] **Step 10: Commit**

```bash
git add -A
git commit -m "chore: repair pnpm workspace and replace eslint with oxlint

pnpm-workspace.yaml had no packages: key, so pnpm refused to run any
command in this directory. Adds the workspace globs, pins pnpm 11 so the
existing allowBuilds block is valid, and moves runtime deps out of the
root package.json ahead of the split.

eslint cannot load under TypeScript 7 (typescript-eslint reads
ts.Extension, which TS 7's main entry does not export), so it is replaced
by oxlint. Adds .env.example, which the repo has never had."
```

---

### Task 2: `packages/config`

The shared tsconfig bases every other package extends. Building this first means Tasks 3–7 each get a one-line tsconfig.

**Files:**
- Create: `packages/config/package.json`
- Create: `packages/config/tsconfig/base.json`
- Create: `packages/config/tsconfig/node.json`
- Create: `packages/config/tsconfig/next.json`

**Interfaces:**
- Produces: three extendable configs, referenced by other packages as `"extends": "@ticketing/config/tsconfig/<name>.json"`.

> **Critical gotcha — do not put `rootDir`/`outDir` in these shared files.** TypeScript resolves relative paths against *the config file they originate in*. A `"rootDir": "src"` written here would resolve to `packages/config/tsconfig/src` for every consumer. Each package sets its own `rootDir`/`outDir`.

- [ ] **Step 1: Create the package manifest**

`packages/config/package.json`:

```json
{
  "name": "@ticketing/config",
  "version": "0.0.0",
  "private": true,
  "exports": {
    "./tsconfig/base.json": "./tsconfig/base.json",
    "./tsconfig/node.json": "./tsconfig/node.json",
    "./tsconfig/next.json": "./tsconfig/next.json"
  }
}
```

No `scripts` — this package emits nothing, so `pnpm -r build` correctly skips it.

- [ ] **Step 2: Create the shared base**

`packages/config/tsconfig/base.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true,
    "isolatedModules": true
  }
}
```

- [ ] **Step 3: Create the Node base**

Used by `common`, `db`, and `api`. `composite` + `declaration` are what make `tsc --build` project references work.

`packages/config/tsconfig/node.json`:

```json
{
  "extends": "./base.json",
  "compilerOptions": {
    "lib": ["ES2022"],
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "composite": true,
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true
  }
}
```

- [ ] **Step 4: Create the Next base**

`packages/config/tsconfig/next.json`:

```json
{
  "extends": "./base.json",
  "compilerOptions": {
    "lib": ["dom", "dom.iterable", "ES2022"],
    "module": "esnext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "allowJs": true,
    "incremental": true,
    "noEmit": true,
    "plugins": [{ "name": "next" }]
  }
}
```

- [ ] **Step 5: Link the workspace and prove `extends` resolves**

```bash
pnpm install
```

Expected: pnpm reports `packages/config` as a workspace project.

- [ ] **Step 6: Commit**

```bash
git add packages/config
git commit -m "feat(config): add shared tsconfig bases

Node base carries composite/declaration so project references work;
Next base carries jsx and bundler resolution. rootDir and outDir are
deliberately omitted - TypeScript resolves relative paths against the
file they are written in, so they must be set per-package."
```

---

### Task 3: `packages/common`

The wire contract shared by web and api. Depends only on zod. Must stay free of Node built-ins and Prisma types so it is safe inside a browser bundle.

**Files:**
- Create: `packages/common/package.json`
- Create: `packages/common/tsconfig.json`
- Create: `packages/common/src/dto/auth.ts`
- Create: `packages/common/src/errors.ts`
- Create: `packages/common/src/index.ts`

**Interfaces:**
- Consumes: `@ticketing/config/tsconfig/node.json` (Task 2)
- Produces:
  - `loginSchema`, `registerSchema` — zod object schemas
  - `LoginInput`, `RegisterInput` — inferred input types
  - `SessionUser` — `{ id, email, firstName, lastName, roles: UserRoleName[], status: UserStatusName }`
  - `UserRoleName` = `"ADMIN" | "ORGANIZER" | "CUSTOMER"`, `UserStatusName` = `"ACTIVE" | "SUSPENDED"`
  - `ApiErrorCode` (const object + type), `ApiErrorBody`

- [ ] **Step 1: Create the manifest**

`packages/common/package.json`:

```json
{
  "name": "@ticketing/common",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "main": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "default": "./dist/index.js"
    }
  },
  "files": ["dist"],
  "scripts": {
    "build": "tsc --build",
    "typecheck": "tsc --noEmit",
    "lint": "oxlint -c ../../.oxlintrc.json src",
    "dev": "tsc --build --watch"
  },
  "dependencies": {
    "zod": "^4.4.3"
  },
  "devDependencies": {
    "@ticketing/config": "workspace:*",
    "typescript": "^7.0.2",
    "oxlint": "^1.79.0"
  }
}
```

- [ ] **Step 2: Create the tsconfig**

`packages/common/tsconfig.json`:

```json
{
  "extends": "@ticketing/config/tsconfig/node.json",
  "compilerOptions": {
    "rootDir": "src",
    "outDir": "dist"
  },
  "include": ["src/**/*"]
}
```

- [ ] **Step 3: Write the auth contract**

`packages/common/src/dto/auth.ts`:

```ts
import { z } from "zod";

/**
 * Email is normalised (trimmed, lowercased) before validation, so the same
 * address always hits the same unique index regardless of how it was typed.
 */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(255));

/** Capped to keep unbounded strings away from argon2, which is CPU-bound. */
export const passwordSchema = z.string().min(8).max(200);

export const loginSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
});

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;

export type UserRoleName = "ADMIN" | "ORGANIZER" | "CUSTOMER";
export type UserStatusName = "ACTIVE" | "SUSPENDED";

/**
 * The only user shape allowed to cross the wire. It has no passwordHash
 * field, which makes leaking the hash a type error rather than a review catch.
 */
export type SessionUser = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  roles: UserRoleName[];
  status: UserStatusName;
};
```

- [ ] **Step 4: Write the shared error codes**

`packages/common/src/errors.ts`:

```ts
export const ApiErrorCode = {
  VALIDATION_FAILED: "VALIDATION_FAILED",
  INVALID_CREDENTIALS: "INVALID_CREDENTIALS",
  ACCOUNT_SUSPENDED: "ACCOUNT_SUSPENDED",
  EMAIL_TAKEN: "EMAIL_TAKEN",
  UNAUTHENTICATED: "UNAUTHENTICATED",
} as const;

export type ApiErrorCode = (typeof ApiErrorCode)[keyof typeof ApiErrorCode];

export type ApiErrorBody = {
  error: {
    code: ApiErrorCode;
    message: string;
  };
};
```

- [ ] **Step 5: Write the barrel**

`packages/common/src/index.ts`:

```ts
export * from "./dto/auth.js";
export * from "./errors.js";
```

Note the `.js` extensions — required under `module: nodenext`.

- [ ] **Step 6: Install, then build**

```bash
pnpm install
pnpm --filter @ticketing/common build
```

Expected: exit 0, and `packages/common/dist/` contains `index.js`, `index.d.ts`, `dto/auth.js`, `dto/auth.d.ts`, `errors.js`, `errors.d.ts`.

- [ ] **Step 7: Verify the built output behaves correctly**

This is the task's real assertion — that the contract validates and normalises as intended.

```bash
node --input-type=module -e "
import { loginSchema, registerSchema, ApiErrorCode } from './packages/common/dist/index.js';
const norm = loginSchema.safeParse({ email: '  Admin@Ticketing.COM ', password: 'Password@123' });
console.log('normalises   :', norm.success, norm.data?.email);
console.log('rejects short:', loginSchema.safeParse({ email: 'a@b.com', password: 'short' }).success);
console.log('rejects email:', loginSchema.safeParse({ email: 'nope', password: 'Password@123' }).success);
console.log('register ok  :', registerSchema.safeParse({ email: 'a@b.com', password: 'Password@123', firstName: 'A', lastName: 'B' }).success);
console.log('error codes  :', ApiErrorCode.INVALID_CREDENTIALS);
"
```

Expected exactly:

```
normalises   : true admin@ticketing.com
rejects short: false
rejects email: false
register ok  : true
error codes  : INVALID_CREDENTIALS
```

- [ ] **Step 8: Lint**

```bash
pnpm --filter @ticketing/common lint
```

Expected: exit 0, `Found 0 warnings and 0 errors`.

- [ ] **Step 9: Commit**

```bash
git add packages/common pnpm-lock.yaml
git commit -m "feat(common): add shared wire contract

zod schemas for login/register with normalised emails and length caps
(the validation the empty modules/auth/auth.validation.ts was meant to
hold), plus the SessionUser DTO. SessionUser deliberately has no
passwordHash field so the API cannot leak the hash without a type error."
```

---

### Task 4: `packages/db`

Moves Prisma wholesale out of the app. The generated client needs two extra generator options or the compiled output will not resolve at runtime.

**Files:**
- Move: `prisma/` → `packages/db/prisma/` (schema, 3 migrations, seed)
- Move: `prisma.config.ts` → `packages/db/prisma.config.ts`
- Modify: `packages/db/prisma/schema.prisma` (generator block)
- Modify: `packages/db/prisma/seed.ts` (imports)
- Create: `packages/db/package.json`, `packages/db/tsconfig.json`
- Create: `packages/db/src/client.ts`, `packages/db/src/index.ts`
- Delete: `lib/prisma.ts`, `lib/env.ts`, `lib/redis.ts` (whole `lib/` directory)

**Interfaces:**
- Consumes: `@ticketing/config/tsconfig/node.json`
- Produces:
  - `createPrismaClient(connectionString: string): PrismaClient`
  - re-exported `UserRole`, `UserStatus` enums and `PrismaClient` type

- [ ] **Step 1: Move the Prisma directory with history intact**

```bash
mkdir -p packages/db
git mv prisma packages/db/prisma
git mv prisma.config.ts packages/db/prisma.config.ts
```

- [ ] **Step 2: Update the generator block**

In `packages/db/prisma/schema.prisma`, replace the `generator client` block:

```prisma
generator client {
  provider            = "prisma-client"
  output              = "../src/generated"
  moduleFormat        = "esm"
  importFileExtension = "js"
}
```

`importFileExtension = "js"` is **mandatory**. The `prisma-client` generator emits TypeScript source that `packages/db` compiles; by default it writes extensionless relative imports (`from "./enums"`), and `tsc` never rewrites import specifiers — so the emitted JavaScript would fail to resolve under Node ESM. Verified: with this option the output compiles and runs.

Leave the `datasource db` block alone. Prisma 7 rejects a `url` there (`P1012`); the URL comes from `prisma.config.ts`.

- [ ] **Step 3: Point `prisma.config.ts` at its new neighbours**

The paths inside it were relative to the repo root and are now relative to `packages/db`. Replace `packages/db/prisma.config.ts` with:

```ts
import "dotenv/config";
import { defineConfig, env } from "prisma/config";

export default defineConfig({
    schema: "prisma/schema.prisma",

    migrations: {
        path: "prisma/migrations",
        seed: "tsx prisma/seed.ts",
    },
    datasource: {
        url: env("DATABASE_URL"),
    },
});
```

The relative paths are unchanged in text but now resolve inside `packages/db`, because Prisma resolves them from the config file's own directory.

- [ ] **Step 4: Create the manifest**

`packages/db/package.json`:

```json
{
  "name": "@ticketing/db",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "main": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "default": "./dist/index.js"
    }
  },
  "files": ["dist"],
  "scripts": {
    "build": "prisma generate && tsc --build",
    "typecheck": "tsc --noEmit",
    "lint": "oxlint -c ../../.oxlintrc.json src",
    "dev": "tsc --build --watch",
    "db:generate": "prisma generate",
    "db:migrate": "prisma migrate dev",
    "db:seed": "prisma db seed",
    "db:studio": "prisma studio"
  },
  "dependencies": {
    "@prisma/adapter-pg": "^7.8.0",
    "@prisma/client": "^7.8.0",
    "pg": "^8.22.0"
  },
  "devDependencies": {
    "@ticketing/config": "workspace:*",
    "@types/node": "^20",
    "@types/pg": "^8.20.0",
    "argon2": "^0.44.0",
    "dotenv": "^17.4.2",
    "oxlint": "^1.79.0",
    "prisma": "^7.8.0",
    "tsx": "^4.23.0",
    "typescript": "^7.0.2"
  }
}
```

`build` runs `prisma generate` first — the compile has nothing to typecheck against otherwise. `argon2` and `tsx` are devDependencies here because only the seed script uses them.

- [ ] **Step 5: Create the tsconfig**

`packages/db/tsconfig.json`:

```json
{
  "extends": "@ticketing/config/tsconfig/node.json",
  "compilerOptions": {
    "rootDir": "src",
    "outDir": "dist"
  },
  "include": ["src/**/*"]
}
```

`src/generated` sits inside `rootDir`, so the generated client compiles as part of this project. That is intentional.

- [ ] **Step 6: Write the client factory**

`packages/db/src/client.ts` — this is the old `lib/prisma.ts`, with the `env` import removed. The package must not validate environment variables; the *app* owns that, and the package takes a connection string.

```ts
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/client.js";

const globalForPrisma = globalThis as typeof globalThis & {
  prisma?: PrismaClient;
};

/**
 * Creates the Prisma client, reusing a cached instance outside production so
 * dev-server hot reloads do not open a new connection pool each time.
 */
export function createPrismaClient(connectionString: string): PrismaClient {
  const existing = globalForPrisma.prisma;
  if (existing) return existing;

  const client = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });

  if (process.env.NODE_ENV !== "production") {
    globalForPrisma.prisma = client;
  }

  return client;
}

export type { PrismaClient };
```

- [ ] **Step 7: Write the barrel**

`packages/db/src/index.ts`:

```ts
export { createPrismaClient } from "./client.js";
export type { PrismaClient } from "./client.js";
export { UserRole, UserStatus } from "./generated/enums.js";
```

- [ ] **Step 8: Fix the seed's imports**

In `packages/db/prisma/seed.ts`, replace the first four import lines:

```ts
import argon2 from "argon2";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/client.js";
import { UserRole, UserStatus } from "../src/generated/enums.js";
```

The `@/app/generated/prisma/client` alias no longer exists. Leave the rest of the file unchanged.

- [ ] **Step 9: Delete the now-dead root `lib/`**

```bash
git rm -f lib/prisma.ts lib/env.ts lib/redis.ts
```

`lib/prisma.ts` became `src/client.ts`. `lib/env.ts` is replaced by per-app env validation (Tasks 5 and 7). `lib/redis.ts` is a 0-byte file and rate limiting is explicitly out of scope.

- [ ] **Step 10: Install and generate**

Requires a `.env` with a real `DATABASE_URL`. Copy `.env.example` to `.env` and fill it in if you have not.

```bash
pnpm install
pnpm --filter @ticketing/db db:generate
```

Expected: `✔ Generated Prisma Client (7.8.0) to .\src\generated`.

This is also the first point at which native build scripts can be checked — the behavioural test for `allowBuilds`, deferred from Task 1. `argon2` is a devDependency of this package (the seed uses it):

```bash
pnpm --filter @ticketing/db exec node -e "require('argon2').hash('x').then(h=>console.log('argon2 OK', h.slice(0,12)))"
```

Expected: `argon2 OK $argon2id$v=`. If it throws about a missing native binding, the build allowlist did not take effect — run `pnpm approve-builds`, re-run `pnpm install`, and retry before continuing.

- [ ] **Step 11: Verify the generated imports carry `.js` extensions**

```bash
grep -n "from \"./enums" packages/db/src/generated/client.ts | head -3
```

Expected: lines ending `from "./enums.js"`. If they are extensionless, `importFileExtension` did not take effect — fix Step 2 before continuing, because the runtime check below will fail.

- [ ] **Step 12: Build**

```bash
pnpm --filter @ticketing/db build
```

Expected: exit 0; `packages/db/dist/index.js`, `dist/client.js`, and `dist/generated/` exist.

- [ ] **Step 13: Verify the compiled output loads and runs in Node**

This is the assertion that the whole generator/compile/runtime chain works.

```bash
node --input-type=module -e "
import { createPrismaClient, UserRole, UserStatus } from './packages/db/dist/index.js';
const prisma = createPrismaClient(process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/ticketing');
console.log('client constructed:', typeof prisma.user.findUnique === 'function');
console.log('enums:', UserRole.ADMIN, UserStatus.SUSPENDED);
await prisma.\$disconnect();
console.log('OK');
"
```

Expected exactly:

```
client constructed: true
enums: ADMIN SUSPENDED
OK
```

- [ ] **Step 14: Verify migrations and seed still work from their new home**

Requires `docker compose up -d`.

```bash
docker compose up -d
pnpm db:migrate
pnpm db:seed
```

Expected: migrate reports the 3 existing migrations already applied (or applies them to a fresh database); seed prints `✅ Database seeded successfully.`

- [ ] **Step 15: Commit**

```bash
git add -A
git commit -m "feat(db): extract Prisma into @ticketing/db

Moves schema, migrations, and seed under packages/db and turns the
client singleton into createPrismaClient(connectionString) so the package
no longer owns env validation.

The generator gains moduleFormat/importFileExtension: it emits TypeScript
source that this package compiles, and its default extensionless imports
do not resolve under Node ESM once tsc has emitted them.

Deletes root lib/ - prisma.ts moved here, env.ts becomes per-app
validation, and redis.ts was an empty file."
```

---

### Task 5: `apps/api` — server skeleton and health route

Stands up the Fastify server with env validation, CORS, and cookies. No auth yet, so this task is independently reviewable: it either boots and answers `/health` or it does not.

**Files:**
- Create: `apps/api/package.json`, `apps/api/tsconfig.json`
- Create: `apps/api/src/env.ts`, `apps/api/src/db.ts`, `apps/api/src/index.ts`
- Create: `apps/api/src/routes/health.ts`

**Interfaces:**
- Consumes: `createPrismaClient` from `@ticketing/db` (Task 4)
- Produces:
  - `env` — frozen, validated `{ NODE_ENV, PORT, DATABASE_URL, SESSION_SECRET, WEB_ORIGIN }`
  - `prisma` — the shared client instance, imported by Task 6
  - `healthRoutes(app: FastifyInstance): Promise<void>`

- [ ] **Step 1: Create the manifest**

`apps/api/package.json`:

```json
{
  "name": "@ticketing/api",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "build": "tsc --build",
    "typecheck": "tsc --noEmit",
    "lint": "oxlint -c ../../.oxlintrc.json src",
    "dev": "tsx watch src/index.ts",
    "start": "node dist/index.js"
  },
  "dependencies": {
    "@fastify/cookie": "^11.1.2",
    "@fastify/cors": "^11.3.0",
    "@ticketing/common": "workspace:*",
    "@ticketing/db": "workspace:*",
    "argon2": "^0.44.0",
    "fastify": "^5.12.1",
    "zod": "^4.4.3"
  },
  "devDependencies": {
    "@ticketing/config": "workspace:*",
    "@types/node": "^20",
    "dotenv": "^17.4.2",
    "oxlint": "^1.79.0",
    "tsx": "^4.23.0",
    "typescript": "^7.0.2"
  }
}
```

- [ ] **Step 2: Create the tsconfig with project references**

`apps/api/tsconfig.json`:

```json
{
  "extends": "@ticketing/config/tsconfig/node.json",
  "compilerOptions": {
    "rootDir": "src",
    "outDir": "dist"
  },
  "references": [
    { "path": "../../packages/common" },
    { "path": "../../packages/db" }
  ],
  "include": ["src/**/*"]
}
```

Every `workspace:*` dependency needs a matching `references` entry, or `tsc --build` will not rebuild dependencies before this project.

- [ ] **Step 3: Write env validation**

`apps/api/src/env.ts`:

```ts
import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  SESSION_SECRET: z.string().min(32, "SESSION_SECRET must be at least 32 characters"),
  WEB_ORIGIN: z.string().min(1).default("http://localhost:3000"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables:");
  console.error(JSON.stringify(parsed.error.issues, null, 2));
  process.exit(1);
}

export const env = Object.freeze(parsed.data);
```

Unlike the old `lib/env.ts`, this validates `SESSION_SECRET` (BASELINE §7.10) and defaults `NODE_ENV` instead of throwing when it is unset.

- [ ] **Step 4: Write the shared client module**

`apps/api/src/db.ts`:

```ts
import { createPrismaClient } from "@ticketing/db";
import { env } from "./env.js";

export const prisma = createPrismaClient(env.DATABASE_URL);
```

- [ ] **Step 5: Write the health route**

`apps/api/src/routes/health.ts`:

```ts
import type { FastifyInstance } from "fastify";

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get("/health", async () => ({ ok: true }));
}
```

- [ ] **Step 6: Write the server bootstrap**

`apps/api/src/index.ts`:

```ts
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import Fastify from "fastify";
import { prisma } from "./db.js";
import { env } from "./env.js";
import { healthRoutes } from "./routes/health.js";

const app = Fastify({ logger: true });

// Credentialed requests require an explicit origin - the browser rejects "*".
await app.register(cors, { origin: [env.WEB_ORIGIN], credentials: true });
await app.register(cookie, { secret: env.SESSION_SECRET });

await app.register(healthRoutes);

async function shutdown(): Promise<void> {
  await app.close();
  await prisma.$disconnect();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

await app.listen({ port: env.PORT, host: "0.0.0.0" });
```

- [ ] **Step 7: Install and build**

```bash
pnpm install
pnpm --filter @ticketing/api build
```

Expected: exit 0. `tsc --build` compiles `common` and `db` first if they are stale.

- [ ] **Step 8: Verify the env guard rejects a bad config**

```bash
SESSION_SECRET=tooshort DATABASE_URL=x node apps/api/dist/index.js
```

Expected: prints the validation issue for `SESSION_SECRET` and exits non-zero. It must **not** start listening.

- [ ] **Step 9: Boot the server and hit `/health`**

In one shell:

```bash
pnpm --filter @ticketing/api start
```

In another:

```bash
curl -s -i http://localhost:4000/health
```

Expected: `HTTP/1.1 200 OK` and body `{"ok":true}`. Stop the server afterwards.

- [ ] **Step 10: Commit**

```bash
git add apps/api pnpm-lock.yaml
git commit -m "feat(api): add standalone Fastify server with health route

Boots on :4000 with CORS restricted to WEB_ORIGIN and credentials
enabled, plus signed cookies. Env validation now covers SESSION_SECRET,
which the old lib/env.ts never checked, and exits rather than starting
with an invalid config."
```

---

### Task 6: `apps/api` — authentication

Ports the auth service off next-auth and onto DB-backed sessions, fixing the defects catalogued in BASELINE §7 along the way. This is the task that makes login work for the first time.

**Files:**
- Create: `apps/api/src/modules/auth/session.ts`
- Create: `apps/api/src/modules/auth/service.ts`
- Create: `apps/api/src/modules/auth/routes.ts`
- Modify: `apps/api/src/index.ts` (register the routes)
- Create: `scripts/verify-auth.mjs`
- Delete: `modules/` (root), `app/api/auth/[...nextauth]/route.ts`

**Interfaces:**
- Consumes: `prisma` (Task 5), `loginSchema` / `registerSchema` / `SessionUser` / `ApiErrorCode` (Task 3)
- Produces:
  - `createSession(userId): Promise<{ sessionToken: string; expires: Date }>`
  - `resolveSession(sessionToken): Promise<SessionUser | null>`
  - `destroySession(sessionToken): Promise<void>`
  - `authenticateUser(email, password): Promise<AuthResult>` where `AuthResult = { ok: true; user: SessionUser } | { ok: false; reason: "INVALID_CREDENTIALS" | "ACCOUNT_SUSPENDED" }`
  - `registerUser(input: RegisterInput): Promise<SessionUser>`
  - `authRoutes(app: FastifyInstance): Promise<void>`

- [ ] **Step 1: Write session management**

`apps/api/src/modules/auth/session.ts`:

```ts
import { randomBytes } from "node:crypto";
import type { SessionUser } from "@ticketing/common";
import { prisma } from "../../db.js";
import { env } from "../../env.js";

export const SESSION_COOKIE = "ticketing_session";

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** The exact column set allowed to leave the API. Mirrors SessionUser. */
export const userSelect = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  roles: true,
  status: true,
} as const;

export async function createSession(
  userId: string,
): Promise<{ sessionToken: string; expires: Date }> {
  const sessionToken = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_TTL_MS);

  await prisma.session.create({ data: { sessionToken, userId, expires } });

  return { sessionToken, expires };
}

export async function resolveSession(
  sessionToken: string,
): Promise<SessionUser | null> {
  const session = await prisma.session.findUnique({
    where: { sessionToken },
    select: { expires: true, user: { select: userSelect } },
  });

  if (!session) return null;

  if (session.expires.getTime() < Date.now()) {
    await prisma.session.deleteMany({ where: { sessionToken } });
    return null;
  }

  // A user suspended mid-session loses access immediately.
  if (session.user.status === "SUSPENDED") return null;

  return session.user as SessionUser;
}

export async function destroySession(sessionToken: string): Promise<void> {
  await prisma.session.deleteMany({ where: { sessionToken } });
}

export function cookieOptions(expires: Date) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: env.NODE_ENV === "production",
    path: "/",
    expires,
    signed: true,
  };
}
```

- [ ] **Step 2: Write the auth service**

`apps/api/src/modules/auth/service.ts`:

```ts
import type { RegisterInput, SessionUser } from "@ticketing/common";
import argon2 from "argon2";
import { prisma } from "../../db.js";
import { userSelect } from "./session.js";

/**
 * A real hash verified on the user-miss path so a missing account costs the
 * same ~100ms as a wrong password. Without it, response timing discloses
 * which emails are registered (BASELINE 7.6).
 */
const dummyHashPromise = argon2.hash("no-such-user-placeholder");

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password);
}

/**
 * argon2.verify takes (digest, plaintext) - the original service had these
 * reversed. It also throws a TypeError on a malformed or foreign digest, which
 * would surface as a 500 rather than a failed login (BASELINE 7.5).
 */
export async function verifyPassword(
  digest: string,
  password: string,
): Promise<boolean> {
  try {
    return await argon2.verify(digest, password);
  } catch {
    return false;
  }
}

export type AuthResult =
  | { ok: true; user: SessionUser }
  | { ok: false; reason: "INVALID_CREDENTIALS" | "ACCOUNT_SUSPENDED" };

export async function authenticateUser(
  email: string,
  password: string,
): Promise<AuthResult> {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { ...userSelect, passwordHash: true },
  });

  if (!user?.passwordHash) {
    await verifyPassword(await dummyHashPromise, password);
    return { ok: false, reason: "INVALID_CREDENTIALS" };
  }

  if (!(await verifyPassword(user.passwordHash, password))) {
    return { ok: false, reason: "INVALID_CREDENTIALS" };
  }

  if (user.status === "SUSPENDED") {
    return { ok: false, reason: "ACCOUNT_SUSPENDED" };
  }

  const { passwordHash, ...safeUser } = user;
  void passwordHash;

  return { ok: true, user: safeUser as SessionUser };
}

export async function registerUser(input: RegisterInput): Promise<SessionUser> {
  const passwordHash = await hashPassword(input.password);

  const user = await prisma.user.create({
    data: {
      email: input.email,
      passwordHash,
      firstName: input.firstName,
      lastName: input.lastName,
      roles: ["CUSTOMER"],
    },
    select: userSelect,
  });

  return user as SessionUser;
}
```

- [ ] **Step 3: Write the routes**

`apps/api/src/modules/auth/routes.ts`:

```ts
import { ApiErrorCode, loginSchema, registerSchema } from "@ticketing/common";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { authenticateUser, registerUser } from "./service.js";
import {
  cookieOptions,
  createSession,
  destroySession,
  resolveSession,
  SESSION_COOKIE,
} from "./session.js";

function unauthenticated(reply: FastifyReply) {
  return reply.code(401).send({
    error: { code: ApiErrorCode.UNAUTHENTICATED, message: "Not signed in." },
  });
}

/** Returns the verified session token from the signed cookie, if present. */
function readSessionToken(request: FastifyRequest): string | null {
  const raw = request.cookies[SESSION_COOKIE];
  if (!raw) return null;

  const unsigned = request.unsignCookie(raw);
  return unsigned.valid && unsigned.value ? unsigned.value : null;
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post("/auth/register", async (request, reply) => {
    const parsed = registerSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: {
          code: ApiErrorCode.VALIDATION_FAILED,
          message: "Invalid registration details.",
        },
      });
    }

    try {
      const user = await registerUser(parsed.data);
      return reply.code(201).send({ user });
    } catch (error) {
      // P2002 = unique constraint violation on User.email
      if ((error as { code?: string }).code === "P2002") {
        return reply.code(409).send({
          error: {
            code: ApiErrorCode.EMAIL_TAKEN,
            message: "That email is already registered.",
          },
        });
      }
      throw error;
    }
  });

  app.post("/auth/login", async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      // Deliberately identical to a failed login - a validation error must not
      // reveal whether the address exists.
      return reply.code(401).send({
        error: {
          code: ApiErrorCode.INVALID_CREDENTIALS,
          message: "Incorrect email or password.",
        },
      });
    }

    const result = await authenticateUser(parsed.data.email, parsed.data.password);

    if (!result.ok) {
      if (result.reason === "ACCOUNT_SUSPENDED") {
        return reply.code(403).send({
          error: {
            code: ApiErrorCode.ACCOUNT_SUSPENDED,
            message: "This account is suspended.",
          },
        });
      }
      return reply.code(401).send({
        error: {
          code: ApiErrorCode.INVALID_CREDENTIALS,
          message: "Incorrect email or password.",
        },
      });
    }

    const { sessionToken, expires } = await createSession(result.user.id);

    return reply
      .setCookie(SESSION_COOKIE, sessionToken, cookieOptions(expires))
      .code(200)
      .send({ user: result.user });
  });

  app.post("/auth/logout", async (request, reply) => {
    const token = readSessionToken(request);
    if (token) await destroySession(token);

    return reply.clearCookie(SESSION_COOKIE, { path: "/" }).code(204).send();
  });

  app.get("/auth/session", async (request, reply) => {
    const token = readSessionToken(request);
    if (!token) return unauthenticated(reply);

    const user = await resolveSession(token);
    if (!user) return unauthenticated(reply);

    return reply.code(200).send({ user });
  });
}
```

- [ ] **Step 4: Register the routes**

In `apps/api/src/index.ts`, add the import beside the health import:

```ts
import { authRoutes } from "./modules/auth/routes.js";
```

and register it directly after `healthRoutes`:

```ts
await app.register(healthRoutes);
await app.register(authRoutes);
```

- [ ] **Step 5: Delete the next-auth remnants**

```bash
git rm -r --force modules
git rm -r --force "app/api"
```

`modules/auth/auth.config.ts` set a `PrismaAdapter` alongside a `CredentialsProvider`, which next-auth v4 resolves to `strategy: "database"` and then rejects — the config could never have worked (BASELINE §7.1). `auth.types.ts`, `auth.validation.ts`, and `index.ts` were all empty; the validation they were meant to hold now lives in `@ticketing/common`.

- [ ] **Step 6: Confirm no next-auth dependency survives**

Task 1 already emptied the root manifest, and `apps/web` (Task 7) never declares them. This is the assertion that nothing reintroduced them:

```bash
grep -rn "next-auth\|@auth/prisma-adapter" --include=package.json . | grep -v node_modules
```

Expected: no output. Also confirm nothing still imports them:

```bash
grep -rn "next-auth" --include=*.ts --include=*.tsx apps packages 2>/dev/null
```

Expected: no output.

- [ ] **Step 7: Build**

```bash
pnpm install
pnpm --filter @ticketing/api build
```

Expected: exit 0.

- [ ] **Step 8: Write the round-trip verification script**

This is the executable check that auth works end to end. Create `scripts/verify-auth.mjs`:

```js
// Verifies the full auth lifecycle against a running API.
// Usage: node scripts/verify-auth.mjs [baseUrl]
const BASE = process.argv[2] ?? "http://localhost:4000";
const email = `verify-${Date.now()}@example.com`;
const password = "Password@123";

let cookie = "";
const failures = [];

function check(label, actual, expected) {
  const ok = actual === expected;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label} (got ${actual}, want ${expected})`);
  if (!ok) failures.push(label);
}

async function call(path, options = {}) {
  const response = await fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
      ...(options.headers ?? {}),
    },
  });
  const setCookie = response.headers.getSetCookie?.() ?? [];
  const session = setCookie.find((c) => c.startsWith("ticketing_session="));
  if (session) cookie = session.split(";")[0];
  return response;
}

check("health", (await call("/health")).status, 200);
check("session before login is 401", (await call("/auth/session")).status, 401);

check(
  "register",
  (await call("/auth/register", {
    method: "POST",
    body: JSON.stringify({ email, password, firstName: "Ver", lastName: "Ify" }),
  })).status,
  201,
);

check(
  "duplicate register is 409",
  (await call("/auth/register", {
    method: "POST",
    body: JSON.stringify({ email, password, firstName: "Ver", lastName: "Ify" }),
  })).status,
  409,
);

check(
  "login with wrong password is 401",
  (await call("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password: "WrongPassword1" }),
  })).status,
  401,
);

const login = await call("/auth/login", {
  method: "POST",
  body: JSON.stringify({ email, password }),
});
check("login", login.status, 200);

const body = await login.json();
check("login returns the user", body.user?.email, email);
check("login never returns passwordHash", body.user?.passwordHash, undefined);

const session = await call("/auth/session");
check("session after login is 200", session.status, 200);
check("session returns the same user", (await session.json()).user?.email, email);

check("logout", (await call("/auth/logout", { method: "POST" })).status, 204);
check("session after logout is 401", (await call("/auth/session")).status, 401);

console.log(failures.length === 0 ? "\nALL CHECKS PASSED" : `\nFAILED: ${failures.join(", ")}`);
process.exit(failures.length === 0 ? 0 : 1);
```

- [ ] **Step 9: Run the round-trip**

Ensure Postgres is up (`docker compose up -d`). In one shell:

```bash
pnpm --filter @ticketing/api start
```

In another:

```bash
node scripts/verify-auth.mjs
```

Expected: every line `PASS`, ending with `ALL CHECKS PASSED`, exit 0.

- [ ] **Step 10: Verify the suspended-user path**

The `SUSPENDED` check is the one behaviour the script above cannot reach without touching the database.

```bash
node --input-type=module -e "
import { createPrismaClient } from './packages/db/dist/index.js';
const prisma = createPrismaClient(process.env.DATABASE_URL);
const user = await prisma.user.findFirst({ where: { email: { startsWith: 'verify-' } }, orderBy: { createdAt: 'desc' } });
await prisma.user.update({ where: { id: user.id }, data: { status: 'SUSPENDED' } });
console.log('suspended:', user.email);
const res = await fetch('http://localhost:4000/auth/login', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: user.email, password: 'Password@123' }),
});
console.log('login status:', res.status, JSON.stringify(await res.json()));
await prisma.\$disconnect();
"
```

Expected: `login status: 403` with code `ACCOUNT_SUSPENDED`. Under the old service this returned a valid session.

- [ ] **Step 11: Lint**

```bash
pnpm --filter @ticketing/api lint
```

Expected: exit 0.

- [ ] **Step 12: Commit**

```bash
git add -A
git commit -m "feat(api): move authentication into the API

Replaces next-auth with DB-backed sessions on the existing Session model,
so no migration is needed. Adds register/login/logout/session routes with
a signed httpOnly cookie.

Fixes the defects that made credentials login impossible or unsafe:
- adapter + CredentialsProvider resolved to the database strategy, which
  next-auth rejects outright
- argon2.verify was called with its arguments reversed
- the service returned the full user row including passwordHash
- SUSPENDED users authenticated normally
- no input validation reached argon2
- a malformed digest threw a 500 instead of failing the login
- the user-miss path skipped verification, disclosing registered emails

Adds scripts/verify-auth.mjs to exercise the whole lifecycle."
```

---

### Task 7: `apps/web` — migrate the frontend

Moves the Next app into `apps/web` and severs its backend dependencies.

**Files:**
- Move: `app/` → `apps/web/app/`
- Move: `next.config.ts`, `postcss.config.mjs` → `apps/web/`
- Create: `apps/web/package.json`, `apps/web/tsconfig.json`
- Create: `apps/web/src/lib/api.ts`
- Delete: root `tsconfig.json` (replaced in Task 8)

**Interfaces:**
- Consumes: `SessionUser` from `@ticketing/common`
- Produces: `api` client — `api.health()`, `api.session()`, `api.login(email, password)`, `api.logout()`

- [ ] **Step 1: Move the app**

`app/api/` was already removed in Task 6, so only UI files remain.

```bash
mkdir -p apps/web
git mv app apps/web/app
git mv next.config.ts apps/web/next.config.ts
git mv postcss.config.mjs apps/web/postcss.config.mjs
```

- [ ] **Step 2: Create the manifest**

Note there is no `"type": "module"` — Next compiles `next.config.ts` as CommonJS, which keeps `__dirname` available in Step 4.

`apps/web/package.json`:

```json
{
  "name": "@ticketing/web",
  "version": "0.1.0",
  "private": true,
  "scripts": {
    "build": "next build",
    "typecheck": "tsc --noEmit",
    "lint": "oxlint -c ../../.oxlintrc.json app src",
    "dev": "next dev",
    "start": "next start"
  },
  "dependencies": {
    "@ticketing/common": "workspace:*",
    "next": "16.2.10",
    "react": "19.2.4",
    "react-dom": "19.2.4"
  },
  "devDependencies": {
    "@tailwindcss/postcss": "^4",
    "@ticketing/config": "workspace:*",
    "@types/node": "^20",
    "@types/react": "^19",
    "@types/react-dom": "^19",
    "oxlint": "^1.79.0",
    "tailwindcss": "^4",
    "typescript": "^7.0.2"
  }
}
```

`@ticketing/db` is deliberately absent. That is the boundary rule, and Task 8 asserts it.

- [ ] **Step 3: Create the tsconfig**

`apps/web/tsconfig.json`:

```json
{
  "extends": "@ticketing/config/tsconfig/next.json",
  "compilerOptions": {
    "baseUrl": ".",
    "paths": {
      "@/*": ["./*"]
    }
  },
  "include": [
    "next-env.d.ts",
    "**/*.ts",
    "**/*.tsx",
    ".next/types/**/*.ts"
  ],
  "exclude": ["node_modules", ".next"]
}
```

No `references` entry: this project is not built by `tsc`, and Turbopack transpiles workspace packages automatically.

- [ ] **Step 4: Update `next.config.ts`**

Replace `apps/web/next.config.ts`:

```ts
import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Next's post-compile type check cannot load TypeScript 7 - its main entry
  // exports only { version, versionMajorMinor }. Turbopack compilation is
  // unaffected. `pnpm typecheck` is the real gate and MUST run in CI.
  typescript: { ignoreBuildErrors: true },

  // Trace from the workspace root so files outside apps/web are included.
  outputFileTracingRoot: path.join(__dirname, "../../"),
};

export default nextConfig;
```

- [ ] **Step 5: Write the API client**

`apps/web/src/lib/api.ts`:

```ts
import type { SessionUser } from "@ticketing/common";

const BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${BASE_URL}${path}`, {
    ...init,
    // Required for the session cookie to travel to the API's origin.
    credentials: "include",
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });

  if (!response.ok) {
    throw new Error(`API ${path} failed with ${response.status}`);
  }

  return response.json() as Promise<T>;
}

export const api = {
  health: () => request<{ ok: boolean }>("/health"),
  session: () => request<{ user: SessionUser }>("/auth/session"),
  login: (email: string, password: string) =>
    request<{ user: SessionUser }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  logout: () =>
    request<void>("/auth/logout", { method: "POST" }),
};
```

- [ ] **Step 6: Remove the old root tsconfig**

```bash
git rm -f tsconfig.json
```

Task 8 replaces it with a solution file.

- [ ] **Step 7: Install and build**

```bash
pnpm install
pnpm --filter @ticketing/web build
```

Expected: exit 0, `✓ Compiled successfully`. This is the first successful `next build` in the repo's history — it failed on the TypeScript 7 type-check step before.

- [ ] **Step 8: Verify the dev server serves the page**

```bash
pnpm --filter @ticketing/web dev
```

Then:

```bash
curl -s http://localhost:3000 | grep -o "Hello World!"
```

Expected: `Hello World!`. Stop the server afterwards.

- [ ] **Step 9: Commit**

```bash
git add -A
git commit -m "feat(web): move the Next app into apps/web

Frontend now depends only on @ticketing/common and reaches the backend
over HTTP through src/lib/api.ts. It has no Prisma dependency.

next.config.ts disables Next's type check because it cannot load
TypeScript 7; pnpm typecheck covers it instead."
```

---

### Task 8: Root wiring, documentation, and full verification

Ties the workspace together and proves every goal in the spec.

**Files:**
- Create: `tsconfig.json` (solution file)
- Modify: `README.md`
- Modify: `AGENTS.md`

- [ ] **Step 1: Create the root solution file**

`tsconfig.json`:

```json
{
  "files": [],
  "references": [
    { "path": "packages/common" },
    { "path": "packages/db" },
    { "path": "apps/api" }
  ]
}
```

`apps/web` is absent because `next build` builds it; `packages/config` is absent because it emits nothing.

- [ ] **Step 2: Verify a root-level project-reference build**

```bash
npx tsc --build --force
```

Expected: exit 0, builds `common` → `db` → `api` in dependency order.

- [ ] **Step 3: Verify the whole workspace from clean**

```bash
node -e "require('node:fs').rmSync('packages/common/dist',{recursive:true,force:true});require('node:fs').rmSync('packages/db/dist',{recursive:true,force:true});require('node:fs').rmSync('apps/api/dist',{recursive:true,force:true})"
pnpm install
pnpm db:generate
pnpm build
pnpm typecheck
pnpm lint
```

Expected: all five exit 0.

- [ ] **Step 4: Assert the boundary rule**

```bash
grep -c "@ticketing/db" apps/web/package.json || echo "PASS: web does not depend on db"
```

Expected: `PASS: web does not depend on db`. If it prints a count, the boundary has been violated — fix before continuing.

- [ ] **Step 5: Assert independent buildability**

The core promise of the conversion: each deployable builds on its own.

```bash
pnpm --filter @ticketing/api build
pnpm --filter @ticketing/web build
pnpm --filter @ticketing/common build
pnpm --filter @ticketing/db build
```

Expected: four independent exit-0 builds.

- [ ] **Step 6: Verify both dev servers run together**

```bash
pnpm dev
```

Expected: Next on `:3000` and Fastify on `:4000` in one command. With both up, in another shell:

```bash
node scripts/verify-auth.mjs
curl -s http://localhost:3000 | grep -o "Hello World!"
```

Expected: `ALL CHECKS PASSED` and `Hello World!`. Stop the servers.

- [ ] **Step 7: Rewrite the README's structure and setup sections**

Replace the `## Project Structure` section body with:

````markdown
```
apps/
  web/        Next.js 16 frontend            :3000
  api/        Fastify backend                :4000
packages/
  common/     shared zod contracts and DTOs
  db/         Prisma schema, migrations, client
  config/     shared tsconfig and lint bases
```

`apps/web` talks to `apps/api` over HTTP and has no database access.
````

Replace the `### Install` through `### Start Development Server` steps with:

````markdown
### Install

```bash
pnpm install
```

### Environment

```bash
cp .env.example .env
```

Then fill in `DATABASE_URL` and generate a `SESSION_SECRET`:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

### Start Infrastructure

```bash
docker compose up -d
```

### Generate the Prisma client, migrate, seed

```bash
pnpm db:generate
pnpm db:migrate
pnpm db:seed
```

### Start both dev servers

```bash
pnpm dev
```

### Other commands

```bash
pnpm build                        # build every package
pnpm typecheck                    # REQUIRED - next build does not typecheck
pnpm lint                         # oxlint across the workspace
pnpm --filter @ticketing/api dev  # one package only
```
````

In the Tech Stack section, change **Backend** from `Next.js Route Handlers` / `Auth.js` to `Fastify 5` / `DB-backed sessions (argon2)`, and add `pnpm workspaces` under Infrastructure.

- [ ] **Step 8: Record the toolchain constraints in AGENTS.md**

Append to `AGENTS.md`:

```markdown
## Monorepo

pnpm workspace. `apps/web` (Next) and `apps/api` (Fastify) are the deployables;
`packages/common`, `packages/db`, `packages/config` are libraries.

**`apps/web` must never depend on `@ticketing/db`.** The frontend reaches the
backend over HTTP only.

## Toolchain constraints

- **TypeScript 7.** Its main entry exports only `{ version, versionMajorMinor }`,
  so anything using the classic compiler API breaks. Consequences:
  - There is no eslint — `oxlint` replaces it. Do not reintroduce
    `eslint-config-next`.
  - `next build` has `ignoreBuildErrors: true` and does **not** typecheck.
    `pnpm typecheck` is the only type gate; it must pass before any merge.
- **`module: nodenext`** in `packages/*` and `apps/api`: relative imports need
  `.js` extensions (`./env.js`). `apps/web` uses bundler resolution and does not.
- **Prisma 7:** no `url` in the `datasource` block — it lives in
  `prisma.config.ts`. The generator's `importFileExtension = "js"` is load-bearing;
  without it the compiled client cannot resolve its own imports at runtime.
```

- [ ] **Step 9: Final full-workspace verification**

```bash
pnpm build && pnpm typecheck && pnpm lint && echo "WORKSPACE GREEN"
```

Expected: `WORKSPACE GREEN`.

- [ ] **Step 10: Commit**

```bash
git add -A
git commit -m "chore: wire the workspace root and update docs

Adds the tsconfig solution file so tsc --build compiles common, db, and
api from the repo root in dependency order.

Documents the layout, the boundary rule, and the TypeScript 7
constraints - particularly that pnpm typecheck is the only type gate now
that next build no longer typechecks."
```

---

## Post-conditions

After Task 8 the repo satisfies the spec's §12:

- [ ] `pnpm install` → `pnpm db:generate` → `pnpm build` → `pnpm typecheck` → `pnpm lint` all exit 0 from a clean clone
- [ ] `pnpm --filter @ticketing/api build` and `pnpm --filter @ticketing/web build` each succeed alone
- [ ] `pnpm dev` boots both servers
- [ ] `node scripts/verify-auth.mjs` reports `ALL CHECKS PASSED`
- [ ] `apps/web/package.json` does not list `@ticketing/db`

## Deliberately not done

Carried over from spec §10, plus one item discovered while planning:

- Rate limiting — `lib/redis.ts` was deleted rather than moved; BASELINE §7.7 stands
- OAuth providers — `Account` / `VerificationToken` / `Authenticator` models remain unused
- Tests — no runner; verification is by the executable checks in each task
- Razorpay / payments
- Tenant-isolation enforcement — the first data route sets the precedent for the whole system and deserves its own design
- UI work — `apps/web` still renders Hello World, and `src/lib/api.ts` is not yet called by any component
