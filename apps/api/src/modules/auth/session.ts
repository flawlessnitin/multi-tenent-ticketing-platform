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
