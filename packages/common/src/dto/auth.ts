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
