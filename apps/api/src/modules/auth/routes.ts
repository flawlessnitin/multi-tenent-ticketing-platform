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
