import { PrismaClient } from '@prisma/client';

import {
  assertM06TestDatabaseIdentity,
  assertM06TestMigrationHistory,
  createM06TestPrismaClient,
  M06TestDatabaseGuardError,
  M06_TEST_MIGRATIONS,
  requireM06TestDatabaseUrl,
} from './m06-test-database.guard';

jest.mock('@prisma/client', () => ({
  PrismaClient: jest.fn(),
}));

describe('M06 Persistent Database Guard', () => {
  // Synthetic credentials only.
  // Never load the actual local test credentials.

  const password = 'synthetic-test-password';

  const validUrl =
    `mysql://be04_test:${password}` +
    '@127.0.0.1:3308/for_her_fashion_m06_test';

  const constructorMock =
    PrismaClient as unknown as jest.Mock;

  const originalTestUrl =
    process.env.BE04_TEST_DATABASE_URL;

  const originalDatabaseUrl =
    process.env.DATABASE_URL;

  function migrationRows() {
    return M06_TEST_MIGRATIONS.map(
      (migrationName) => ({
        migrationName,
        finishedAt: new Date(
          '2026-12-05T12:00:00.000Z',
        ) as Date | null,
        rolledBackAt: null as Date | null,
      }),
    );
  }

  function setup() {
    const prisma = {
      $connect: jest.fn().mockResolvedValue(undefined),

      $disconnect: jest.fn().mockResolvedValue(undefined),

      $queryRaw: jest.fn(),
    };

    prisma.$queryRaw
      .mockResolvedValueOnce([
        {
          databaseName: 'for_her_fashion_m06_test',
          authenticatedUser: 'be04_test@%',
        },
      ])
      .mockResolvedValueOnce(migrationRows());

    constructorMock.mockReturnValue(prisma);

    return {
      prisma,
      client: prisma as unknown as PrismaClient,
    };
  }

  beforeEach(() => {
    jest.resetAllMocks();

    delete process.env.BE04_TEST_DATABASE_URL;

    delete process.env.DATABASE_URL;
  });

  afterEach(() => {
    if (originalTestUrl === undefined) {
      delete process.env.BE04_TEST_DATABASE_URL;
    } else {
      process.env.BE04_TEST_DATABASE_URL =
        originalTestUrl;
    }

    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL =
        originalDatabaseUrl;
    }
  });

  it('GUARD-01 accepts an explicit valid test URL', () => {
    expect(
      requireM06TestDatabaseUrl(validUrl),
    ).toBe(validUrl);
  });

  it('GUARD-02 reads the dedicated test environment variable', () => {
    process.env.BE04_TEST_DATABASE_URL = validUrl;

    expect(
      requireM06TestDatabaseUrl(),
    ).toBe(validUrl);
  });

  it('GUARD-03 never falls back to DATABASE_URL', () => {
    process.env.DATABASE_URL = validUrl;

    expect(() =>
      requireM06TestDatabaseUrl(),
    ).toThrow('explicit test URL is required');

    expect(constructorMock).not.toHaveBeenCalled();
  });

  it.each([
    '',
    ' ',
    'not-a-url',
    'mysql://',
    ` ${validUrl}`,
    `${validUrl} `,
  ])(
    'GUARD-04 rejects malformed or empty input',
    (value) => {
      expect(() =>
        requireM06TestDatabaseUrl(value),
      ).toThrow(M06TestDatabaseGuardError);
    },
  );

  it.each([
    'postgresql:',
    'http:',
    'https:',
  ])(
    'GUARD-05 rejects unexpected protocol %s',
    (protocol) => {
      expect(() =>
        requireM06TestDatabaseUrl(
          validUrl.replace('mysql:', protocol),
        ),
      ).toThrow('unexpected protocol');
    },
  );

  it.each([
    'localhost',
    '192.168.1.10',
    'example.com',
    '[::1]',
  ])(
    'GUARD-06 rejects unexpected hostname %s',
    (hostname) => {
      expect(() =>
        requireM06TestDatabaseUrl(
          validUrl.replace('127.0.0.1', hostname),
        ),
      ).toThrow('unexpected hostname');
    },
  );

  it.each([
    '3306',
    '3307',
    '3309',
    '443',
  ])(
    'GUARD-07 rejects unexpected port %s',
    (port) => {
      expect(() =>
        requireM06TestDatabaseUrl(
          validUrl.replace(':3308/', `:${port}/`),
        ),
      ).toThrow('unexpected port');
    },
  );

  it.each([
    'for_her_fashion_dev',
    'for_her_fashion_m03_test',
    'production',
    'mysql',
  ])(
    'GUARD-08 rejects unexpected database %s',
    (database) => {
      expect(() =>
        requireM06TestDatabaseUrl(
          validUrl.replace(
            'for_her_fashion_m06_test',
            database,
          ),
        ),
      ).toThrow('unexpected database');
    },
  );

  it.each([
    'root',
    'admin',
    'be02_test',
  ])(
    'GUARD-09 rejects unexpected account %s',
    (username) => {
      expect(() =>
        requireM06TestDatabaseUrl(
          validUrl.replace('be04_test', username),
        ),
      ).toThrow('unexpected account');
    },
  );

  it('GUARD-10 rejects an empty password', () => {
    expect(() =>
      requireM06TestDatabaseUrl(
        validUrl.replace(password, ''),
      ),
    ).toThrow('password is required');
  });

  it.each([
    '?connection_limit=10',
    '?socket=/tmp/mysql.sock',
    '#fragment',
    '?sslaccept=strict#fragment',
  ])(
    'GUARD-11 rejects query parameters and fragments',
    (suffix) => {
      expect(() =>
        requireM06TestDatabaseUrl(
          validUrl + suffix,
        ),
      ).toThrow(
        'query parameters and fragments are forbidden',
      );
    },
  );

  it('GUARD-12 accepts the expected database identity', async () => {
    const s = setup();

    await expect(
      assertM06TestDatabaseIdentity(s.client),
    ).resolves.toBeUndefined();

    expect(s.prisma.$queryRaw)
      .toHaveBeenCalledTimes(1);
  });

  it.each([
    'for_her_fashion_dev',
    'production',
    null,
  ])(
    'GUARD-13 rejects connected database %s',
    async (databaseName) => {
      const s = setup();

      s.prisma.$queryRaw
        .mockReset()
        .mockResolvedValue([
          {
            databaseName,
            authenticatedUser: 'be04_test@%',
          },
        ]);

      await expect(
        assertM06TestDatabaseIdentity(s.client),
      ).rejects.toThrow(
        'connected database identity mismatch',
      );
    },
  );

  it.each([
    'root@localhost',
    'admin@%',
    'be04_test_other@%',
    'be04_test',
    null,
  ])(
    'GUARD-14 rejects connected account %s',
    async (authenticatedUser) => {
      const s = setup();

      s.prisma.$queryRaw
        .mockReset()
        .mockResolvedValue([
          {
            databaseName:
              'for_her_fashion_m06_test',
            authenticatedUser,
          },
        ]);

      await expect(
        assertM06TestDatabaseIdentity(s.client),
      ).rejects.toThrow(
        'connected account identity mismatch',
      );
    },
  );

  it('GUARD-15 accepts all nine completed migrations', async () => {
    const s = setup();

    s.prisma.$queryRaw
      .mockReset()
      .mockResolvedValue(migrationRows());

    expect(M06_TEST_MIGRATIONS).toHaveLength(9);

    await expect(
      assertM06TestMigrationHistory(s.client),
    ).resolves.toBeUndefined();
  });

  it.each([
    0,
    8,
    10,
  ])(
    'GUARD-16 rejects migration count %s',
    async (count) => {
      const s = setup();

      const rows = migrationRows();

      const result =
        count <= rows.length
          ? rows.slice(0, count)
          : [...rows, { ...rows[0] }];

      s.prisma.$queryRaw
        .mockReset()
        .mockResolvedValue(result);

      await expect(
        assertM06TestMigrationHistory(s.client),
      ).rejects.toThrow(
        'unexpected migration count',
      );
    },
  );

  it('GUARD-17 rejects an unexpected migration name', async () => {
    const s = setup();

    const rows = migrationRows();

    rows[0].migrationName =
      'unexpected_migration';

    s.prisma.$queryRaw
      .mockReset()
      .mockResolvedValue(rows);

    await expect(
      assertM06TestMigrationHistory(s.client),
    ).rejects.toThrow(
      'invalid migration history',
    );
  });

  it.each([
    null,
    new Date(NaN),
  ])(
    'GUARD-18 rejects invalid migration completion',
    async (finishedAt) => {
      const s = setup();

      const rows = migrationRows();

      rows[0].finishedAt = finishedAt;

      s.prisma.$queryRaw
        .mockReset()
        .mockResolvedValue(rows);

      await expect(
        assertM06TestMigrationHistory(s.client),
      ).rejects.toThrow(
        'invalid migration history',
      );
    },
  );

  it('GUARD-19 rejects a rolled-back migration', async () => {
    const s = setup();

    const rows = migrationRows();

    rows[0].rolledBackAt = new Date();

    s.prisma.$queryRaw
      .mockReset()
      .mockResolvedValue(rows);

    await expect(
      assertM06TestMigrationHistory(s.client),
    ).rejects.toThrow(
      'invalid migration history',
    );
  });

  it('GUARD-20 creates a verified client with an explicit datasource', async () => {
    const s = setup();

    const result =
      await createM06TestPrismaClient(validUrl);

    expect(result).toBe(s.client);

    expect(constructorMock)
      .toHaveBeenCalledTimes(1);

    expect(constructorMock)
      .toHaveBeenCalledWith({
        datasourceUrl: validUrl,
      });

    expect(s.prisma.$connect)
      .toHaveBeenCalledTimes(1);

    expect(s.prisma.$queryRaw)
      .toHaveBeenCalledTimes(2);

    expect(s.prisma.$disconnect)
      .not.toHaveBeenCalled();

    expect(
      s.prisma.$connect.mock.invocationCallOrder[0],
    ).toBeLessThan(
      s.prisma.$queryRaw.mock.invocationCallOrder[0],
    );
  });

  it('GUARD-21 refuses to construct a client for an unsafe URL', async () => {
    await expect(
      createM06TestPrismaClient(
        validUrl.replace(':3308/', ':3307/'),
      ),
    ).rejects.toThrow('unexpected port');

    expect(constructorMock)
      .not.toHaveBeenCalled();
  });

  it('GUARD-22 disconnects after identity verification fails', async () => {
    const s = setup();

    s.prisma.$queryRaw
      .mockReset()
      .mockResolvedValueOnce([
        {
          databaseName: 'for_her_fashion_dev',
          authenticatedUser: 'be04_test@%',
        },
      ]);

    await expect(
      createM06TestPrismaClient(validUrl),
    ).rejects.toThrow(
      'connected database identity mismatch',
    );

    expect(s.prisma.$queryRaw)
      .toHaveBeenCalledTimes(1);

    expect(s.prisma.$disconnect)
      .toHaveBeenCalledTimes(1);
  });

  it('GUARD-22B disconnects after migration verification fails', async () => {
    const s = setup();

    s.prisma.$queryRaw
      .mockReset()
      .mockResolvedValueOnce([
        {
          databaseName:
            'for_her_fashion_m06_test',
          authenticatedUser: 'be04_test@%',
        },
      ])
      .mockResolvedValueOnce([]);

    await expect(
      createM06TestPrismaClient(validUrl),
    ).rejects.toThrow(
      'unexpected migration count',
    );

    expect(s.prisma.$disconnect)
      .toHaveBeenCalledTimes(1);
  });

  it('GUARD-23 sanitizes connection failures', async () => {
    const s = setup();

    s.prisma.$connect.mockRejectedValueOnce(
      new Error(`Connection failed: ${validUrl}`),
    );

    await expect(
      createM06TestPrismaClient(validUrl),
    ).rejects.toThrow(
      /^M06 test database guard: connection or schema verification failed\.$/,
    );

    expect(s.prisma.$queryRaw)
      .not.toHaveBeenCalled();

    expect(s.prisma.$disconnect)
      .toHaveBeenCalledTimes(1);
  });

  it('GUARD-23B sanitizes query failures', async () => {
    const s = setup();

    s.prisma.$queryRaw
      .mockReset()
      .mockRejectedValueOnce(
        new Error(`Query failed: ${validUrl}`),
      );

    await expect(
      createM06TestPrismaClient(validUrl),
    ).rejects.toThrow(
      /^M06 test database guard: connection or schema verification failed\.$/,
    );

    expect(s.prisma.$disconnect)
      .toHaveBeenCalledTimes(1);
  });

  it('GUARD-24 preserves the original guard error', async () => {
    const s = setup();

    s.prisma.$queryRaw
      .mockReset()
      .mockResolvedValueOnce([]);

    s.prisma.$disconnect.mockRejectedValueOnce(
      new Error('Disconnect failed'),
    );

    await expect(
      createM06TestPrismaClient(validUrl),
    ).rejects.toThrow(
      'unexpected identity result',
    );

    expect(s.prisma.$disconnect)
      .toHaveBeenCalledTimes(1);
  });
});
