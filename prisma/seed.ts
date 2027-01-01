import "dotenv/config";
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma";

async function upsertUser(
  email: string,
  name: string,
  password: string,
  balanceMinor: bigint,
  role: "USER" | "ADMIN" = "USER"
) {
  const passwordHash = await bcrypt.hash(password, 12);
  const user = await prisma.user.upsert({
    where: { email },
    update: { name, passwordHash, role },
    create: { email, name, passwordHash, role },
  });

  const existing = await prisma.account.findFirst({
    where: { userId: user.id, currency: "NGN" },
  });

  if (existing) {
    await prisma.account.update({
      where: { id: existing.id },
      data: { balanceMinor, status: "ACTIVE" },
    });
    return;
  }

  await prisma.account.create({
    data: {
      userId: user.id,
      currency: "NGN",
      balanceMinor,
    },
  });
}

async function main() {
  await upsertUser("alice@example.com", "Alice", "Password123!", 100_00n);
  await upsertUser("bob@example.com", "Bob", "Password123!", 25_00n);
  await upsertUser("admin@example.com", "Admin", "Password123!", 0n, "ADMIN");
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
