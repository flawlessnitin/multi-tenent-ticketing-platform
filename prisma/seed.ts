import argon2 from "argon2";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/app/generated/prisma/client";
import { UserRole, UserStatus } from "../app/generated/prisma/enums";

const prisma = new PrismaClient({
    adapter: new PrismaPg({
        connectionString: process.env.DATABASE_URL,
    }),
});

const PASSWORD = "Password@123";

async function main() {
    const hashedPassword = await argon2.hash(PASSWORD);

    await prisma.user.upsert({
        where: {
            email: "admin@ticketing.com",
        },
        update: {
            firstName: "Admin",
            lastName: "User",
            phoneNumber: "9999999991",
            roles: [UserRole.ADMIN],
            status: UserStatus.ACTIVE,
        },
        create: {
            email: "admin@ticketing.com",
            firstName: "Admin",
            lastName: "User",
            phoneNumber: "9999999991",
            roles: [UserRole.ADMIN],
            status: UserStatus.ACTIVE,
            passwordHash: hashedPassword,
        },
    });

    await prisma.user.upsert({
        where: {
            email: "organizer@ticketing.com",
        },
        update: {
            firstName: "Event",
            lastName: "Organizer",
            phoneNumber: "9999999992",
            roles: [UserRole.ORGANIZER],
            status: UserStatus.ACTIVE,
        },
        create: {
            email: "organizer@ticketing.com",
            firstName: "Event",
            lastName: "Organizer",
            phoneNumber: "9999999992",
            roles: [UserRole.ORGANIZER],
            status: UserStatus.ACTIVE,
            passwordHash: hashedPassword,
        },
    });

    await prisma.user.upsert({
        where: {
            email: "customer@ticketing.com",
        },
        update: {
            firstName: "John",
            lastName: "Doe",
            phoneNumber: "9999999993",
            roles: [UserRole.CUSTOMER],
            status: UserStatus.ACTIVE,
        },
        create: {
            email: "customer@ticketing.com",
            firstName: "John",
            lastName: "Doe",
            phoneNumber: "9999999993",
            roles: [UserRole.CUSTOMER],
            status: UserStatus.ACTIVE,
            passwordHash: hashedPassword,
        },
    });

    console.log("✅ Database seeded successfully.");
}

main()
    .catch((error) => {
        console.error(error);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
