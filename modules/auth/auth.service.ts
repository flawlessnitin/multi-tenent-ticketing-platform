import { prisma } from "@/lib/prisma";
import { verify } from "argon2";

 export async function authenticateUser(
     email: string,
     password: string,
 ) {
     const user = await prisma.user.findUnique({
         where: { email },
     });
 
     if (!user) return null;
 
     if (!user.passwordHash) return null;
 
     const valid = await verify(
         user.passwordHash,
         password,
     );
 
     if (!valid) return null;
 
     return user;
 }