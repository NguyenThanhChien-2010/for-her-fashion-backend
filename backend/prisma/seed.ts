import { PrismaClient, UserRole, UserStatus } from "@prisma/client";
import * as argon2 from "argon2";

// Seed Admin local; mật khẩu chỉ lấy từ biến môi trường.
const prisma = new PrismaClient();

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL ?? "admin@forher.local";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD;
const ADMIN_FULL_NAME = process.env.SEED_ADMIN_FULL_NAME ?? "Quản trị For Her";

const CATEGORY_SEEDS = [
  { name: "Áo dài", slug: "ao-dai" },
  { name: "Áo Kiểu - Áo Công Sở", slug: "ao-kieu-ao-cong-so" },
  { name: "Áo Yếm - Áo Bà Ba", slug: "ao-yem-ao-ba-ba" },
  { name: "Quần", slug: "quan" },
  { name: "Chân Váy", slug: "chan-vay" },
  { name: "Đầm Thiết Kế", slug: "dam-thiet-ke" },
  { name: "Tiệm Vải Minh Minh", slug: "tiem-vai-minh-minh" },
] as const;

async function seedAdmin(): Promise<void> {
  if (!ADMIN_PASSWORD) {
    console.warn(
      "SEED_ADMIN_PASSWORD is not set; skipped Admin seed and continued with other seed data.",
    );
    return;
  }

  const email = ADMIN_EMAIL.trim().toLowerCase();
  const existing = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });
  if (existing) {
    console.log(`Admin ${email} already exists (id=${existing.id}); skipped.`);
    return;
  }

  if (ADMIN_PASSWORD.length < 8) {
    throw new Error("SEED_ADMIN_PASSWORD must be at least 8 characters.");
  }

  const passwordHash = await argon2.hash(ADMIN_PASSWORD, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 4,
  });

  const admin = await prisma.user.create({
    data: {
      email,
      passwordHash,
      fullName: ADMIN_FULL_NAME,
      role: UserRole.ADMIN,
      status: UserStatus.ACTIVE,
      // Admin nội bộ dùng được ngay, không cần xác thực email.
      emailVerifiedAt: new Date(),
    },
    select: { id: true, email: true, role: true },
  });

  await prisma.auditLog.create({
    data: {
      actorId: admin.id,
      action: "SEED_ADMIN_CREATED",
      entityType: "User",
      entityId: String(admin.id),
    },
  });

  console.log(
    `Created admin ${admin.email} (id=${admin.id}, role=${admin.role}).`,
  );
}

async function seedCategories(): Promise<void> {
  await prisma.$transaction(
    CATEGORY_SEEDS.map((category, index) =>
      prisma.category.upsert({
        where: { slug: category.slug },
        create: {
          ...category,
          sortOrder: index + 1,
          isActive: true,
        },
        update: {
          name: category.name,
          sortOrder: index + 1,
          isActive: true,
        },
      }),
    ),
  );

  console.log(`Seeded ${CATEGORY_SEEDS.length} product categories.`);
}

async function main(): Promise<void> {
  await seedAdmin();
  await seedCategories();
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
