import type { NextAuthOptions } from "next-auth";
import { PrismaAdapter } from "@auth/prisma-adapter";
import CredentialsProvider from "next-auth/providers/credentials";
import { prisma } from "@/lib/prisma";
import { authenticateUser } from "@/modules/auth/auth.service";
export const authOptions: NextAuthOptions = {
    adapter: PrismaAdapter(prisma),
  providers: [CredentialsProvider({
    name: "Credentials",
    credentials: {
      email: { label: "Email", type: "email" },
      password: { label: "Password", type: "password" },
    },
    async authorize(credentials) {
      if (!credentials) return null;
      return authenticateUser(credentials.email, credentials.password);
    },
  })]
};
