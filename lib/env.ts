import { z } from "zod";
const envSchema = z.object({
    DATABASE_URL: z.string().url(),
    NODE_ENV: z.enum(["development", "production", "test"]),
    PORT: z.coerce.number().default(3000),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
    console.error(parsed.error.format());
    throw new Error("Invalid environment variables");
}
export const env = Object.freeze(parsed.data);
