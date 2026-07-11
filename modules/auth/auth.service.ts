import { prisma } from "@/lib/prisma";
import { verify, hash } from "argon2";

export async function authenticateUser(email: string, password: string) {
  const user = await prisma.user.findUnique({
    where: { email },
  });

  if (!user) return null;

  if (!user.passwordHash) return null;

  const valid = await verifyPassword(password, user.passwordHash);

  if (!valid) return null;

  return user;
}

export async function hashPassword(password: string) {
  const hashPass = await hash(password);
  return hashPass;
}
export async function verifyPassword(password: string, hash: string) {
  const valid = await verify(password, hash);
  return valid;
}
