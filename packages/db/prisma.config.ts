import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { defineConfig, env } from "prisma/config";

// pnpm runs package scripts with cwd set to this package, so the workspace
// root .env is resolved from this file's location rather than from cwd.
config({
    path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.env"),
});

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
