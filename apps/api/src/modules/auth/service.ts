import type { RegisterInput, SessionUser } from "@ticketing/common";
import argon2 from "argon2";
import { prisma } from "../../db.js";
import { userSelect } from "./session.js";

/**
 * A real hash verified on the user-miss path so a missing account costs the
 * same ~100ms as a wrong password. Without it, response timing discloses
 * which emails are registered.
 */
const dummyHashPromise = argon2.hash("no-such-user-placeholder");

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password);
}

/**
 * argon2.verify takes (digest, plaintext) - the original service had these
 * reversed. It also throws a TypeError on a malformed or foreign digest, which
 * would surface as a 500 rather than a failed login.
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
