import { PrismaPg } from "@prisma/adapter-pg";
import env from "../../config/env.js";
import { PrismaClient } from "../../generated/prisma/client.js";

const adapter = new PrismaPg(
    { 
        connectionString: env.DATABASE_URL,
        max: 10,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 5_000,
        maxLifetimeSeconds: 0,

    }
);

const globalForPrisma = globalThis as unknown as {
    prisma: PrismaClient | undefined;
}

export const prisma = 
    globalForPrisma.prisma ??
        new PrismaClient({
            adapter,
            log: env.NODE_ENV === "development" ? ["warn", "error"] : ["error"]
        });


if(env.NODE_ENV !== "production") {
    globalForPrisma.prisma = prisma;
}

export async function connectDatabase(): Promise<void> {
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1 AS connected;`;
    console.log("Database connection verified.");
}

export async function disconnectDatabase(): Promise<void> {
    await prisma.$disconnect();
}
