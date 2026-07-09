import { PrismaClient } from "@/app/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { env } from "./env";

// Prevent multiple Prisma Client instances during development (HMR)
const globalForPrisma = globalThis as typeof globalThis & {
    prisma?: PrismaClient;
};

export const prisma =
    globalForPrisma.prisma ??
    new PrismaClient({
        adapter: new PrismaPg({ connectionString: env.DATABASE_URL }),
    });

if (env.NODE_ENV !== "production") {
    globalForPrisma.prisma = prisma;
}
