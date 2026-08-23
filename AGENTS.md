<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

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
  - `baseUrl` was removed in TS 7. Use `paths` alone, resolved relative to the
    tsconfig that declares them.
- **`module: nodenext`** in `packages/*` and `apps/api`: relative imports need
  `.js` extensions (`./env.js`). `apps/web` uses bundler resolution and does not.
- **Prisma 7:** no `url` in the `datasource` block — it lives in
  `prisma.config.ts`. The generator's `importFileExtension = "js"` is load-bearing;
  without it the compiled client cannot resolve its own imports at runtime.
- **`.env` lives at the workspace root only.** pnpm runs package scripts with cwd
  set to the package, so `apps/api/src/env.ts` and `packages/db/prisma.config.ts`
  resolve it from their own file location, not from cwd.
- **pnpm 11** enforces `minimumReleaseAge`; very fresh package versions are
  rejected until they age out.

- **Build is serialized** (`--workspace-concurrency=1`). Next cannot detect
  TypeScript 7, so `next build` runs `pnpm add typescript` mid-build; in parallel
  that mutates node_modules while other packages are emitting.
- **Stop `pnpm dev` before building.** The package `dev` scripts run
  `tsc --build --watch`, which will rewrite `dist/` underneath a concurrent build.
- `pnpm clean:all` removes `dist`/`.next` **and** `tsconfig.tsbuildinfo`. Deleting
  `dist` alone leaves tsc believing the project is up to date, and it emits nothing.
