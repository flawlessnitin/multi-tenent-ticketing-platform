import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import Fastify from "fastify";
import { prisma } from "./db.js";
import { env } from "./env.js";
import { authRoutes } from "./modules/auth/routes.js";
import { healthRoutes } from "./routes/health.js";

const app = Fastify({ logger: true });

// Bodyless POSTs (logout) commonly still carry a JSON content-type; Fastify
// rejects those with 400 unless an empty body is parsed as null.
app.addContentTypeParser(
  "application/json",
  { parseAs: "string" },
  (_request, body: string, done) => {
    if (body === "") return done(null, null);
    try {
      done(null, JSON.parse(body));
    } catch (error) {
      done(error as Error, undefined);
    }
  },
);

// Credentialed requests require an explicit origin - the browser rejects "*".
await app.register(cors, { origin: [env.WEB_ORIGIN], credentials: true });
await app.register(cookie, { secret: env.SESSION_SECRET });

await app.register(healthRoutes);
await app.register(authRoutes);

async function shutdown(): Promise<void> {
  await app.close();
  await prisma.$disconnect();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

await app.listen({ port: env.PORT, host: "0.0.0.0" });
