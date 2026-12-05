import { PrismaClient } from '@prisma/client';

export const M06_TEST_DATABASE = Object.freeze({
  protocol: 'mysql:',
  hostname: '127.0.0.1',
  port: '3308',
  database: 'for_her_fashion_m06_test',
  username: 'be04_test',
  environmentVariable: 'BE04_TEST_DATABASE_URL',
});

export const M06_TEST_MIGRATIONS = Object.freeze([
  '20261128000000_baseline',
  '20261129120000_add_product_discount_and_manual_labels',
  '20261129130000_initialize_inventory_for_existing_variants',
  '20261130100000_internal_account_password_setup',
  '20261201090000_add_recently_viewed_products',
  '20261201100000_add_product_details',
  '20261203000000_add_kiotviet_source_modified_at',
  '20261203160000_add_banners',
  '20261204000000_remove_banner_copy_fields',
]);

export class M06TestDatabaseGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'M06TestDatabaseGuardError';
  }
}

function rejectTarget(reason: string): never {
  throw new M06TestDatabaseGuardError(
    `M06 test database guard: ${reason}.`,
  );
}

/**
 * Validate an explicit test connection.
 *
 * Never fall back to DATABASE_URL.
 * Never include credentials in error messages.
 */
export function requireM06TestDatabaseUrl(
  value: string | undefined =
    process.env.BE04_TEST_DATABASE_URL,
): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.trim() !== value
  ) {
    return rejectTarget('explicit test URL is required');
  }

  let url: URL;

  try {
    url = new URL(value);
  } catch {
    return rejectTarget('invalid URL');
  }

  if (url.protocol !== M06_TEST_DATABASE.protocol) {
    return rejectTarget('unexpected protocol');
  }

  if (url.hostname !== M06_TEST_DATABASE.hostname) {
    return rejectTarget('unexpected hostname');
  }

  if (url.port !== M06_TEST_DATABASE.port) {
    return rejectTarget('unexpected port');
  }

  if (
    url.pathname !== `/${M06_TEST_DATABASE.database}`
  ) {
    return rejectTarget('unexpected database');
  }

  if (url.username !== M06_TEST_DATABASE.username) {
    return rejectTarget('unexpected account');
  }

  if (url.password.length === 0) {
    return rejectTarget('password is required');
  }

  if (url.search !== '' || url.hash !== '') {
    return rejectTarget(
      'query parameters and fragments are forbidden',
    );
  }

  return url.toString();
}

interface DatabaseIdentityRow {
  databaseName: string | null;
  authenticatedUser: string;
}

interface MigrationHistoryRow {
  migrationName: string;
  finishedAt: Date | null;
  rolledBackAt: Date | null;
}

/**
 * Verify the actual connected database using read-only SQL.
 *
 * No migrations, seeds, deletes, resets or writes.
 */
export async function assertM06TestDatabaseIdentity(
  prisma: PrismaClient,
): Promise<void> {
  const rows = await prisma.$queryRaw<
    DatabaseIdentityRow[]
  >`
    SELECT
      DATABASE() AS databaseName,
      CURRENT_USER() AS authenticatedUser
  `;

  if (rows.length !== 1) {
    return rejectTarget('unexpected identity result');
  }

  const identity = rows[0];

  if (
    identity.databaseName !==
      M06_TEST_DATABASE.database
  ) {
    return rejectTarget(
      'connected database identity mismatch',
    );
  }

  if (
    typeof identity.authenticatedUser !== 'string' ||
    !identity.authenticatedUser.startsWith(
      `${M06_TEST_DATABASE.username}@`,
    )
  ) {
    return rejectTarget(
      'connected account identity mismatch',
    );
  }
}

/**
 * Require the previously verified migration history.
 */
export async function assertM06TestMigrationHistory(
  prisma: PrismaClient,
): Promise<void> {
  const rows = await prisma.$queryRaw<
    MigrationHistoryRow[]
  >`
    SELECT
      migration_name AS migrationName,
      finished_at AS finishedAt,
      rolled_back_at AS rolledBackAt
    FROM _prisma_migrations
    ORDER BY migration_name
  `;

  if (rows.length !== M06_TEST_MIGRATIONS.length) {
    return rejectTarget('unexpected migration count');
  }

  for (
    let index = 0;
    index < M06_TEST_MIGRATIONS.length;
    index++
  ) {
    const row = rows[index];

    if (
      row.migrationName !== M06_TEST_MIGRATIONS[index] ||
      !(row.finishedAt instanceof Date) ||
      !Number.isFinite(row.finishedAt.getTime()) ||
      row.rolledBackAt !== null
    ) {
      return rejectTarget('invalid migration history');
    }
  }
}

/**
 * Return a verified Prisma client for M06 integration tests.
 *
 * The caller owns the client and must disconnect it in finally.
 * Never replace the explicit datasource with a default client.
 */
export async function createM06TestPrismaClient(
  value?: string,
): Promise<PrismaClient> {
  const datasourceUrl =
    requireM06TestDatabaseUrl(value);

  const prisma = new PrismaClient({
    datasourceUrl,
  });

  try {
    await prisma.$connect();

    await assertM06TestDatabaseIdentity(prisma);

    await assertM06TestMigrationHistory(prisma);

    return prisma;
  } catch (error) {
    try {
      await prisma.$disconnect();
    } catch {
      // Preserve the original guard failure.
    }

    if (error instanceof M06TestDatabaseGuardError) {
      throw error;
    }

    return rejectTarget(
      'connection or schema verification failed',
    );
  }
}
