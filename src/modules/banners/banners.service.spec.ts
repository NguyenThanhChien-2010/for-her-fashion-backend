import { UserRole } from '@prisma/client';
import { IdempotencyService } from '../../common/services/idempotency.service';
import { PrismaService } from '../prisma/prisma.service';
import { BannersService } from './banners.service';

const bannerRow = {
  id: 1,
  fileId: 10,
  title: 'Vẻ đẹp tự nhiên',
  description: null,
  buttonText: null,
  linkUrl: null,
  position: 'HOME_HERO' as const,
  sortOrder: 0,
  isActive: true,
  createdAt: new Date('2026-12-03T08:30:00.000Z'),
  updatedAt: new Date('2026-12-03T08:30:00.000Z'),
  file: { storageKey: 'home-hero.jpg' },
};

describe('BannersService', () => {
  it('returns active public banners with imageUrl', async () => {
    const prisma = {
      banner: { findMany: jest.fn().mockResolvedValue([bannerRow]) },
    } as unknown as PrismaService;
    const service = new BannersService(prisma, {} as IdempotencyService);

    await expect(service.listPublic({ position: 'HOME_HERO' })).resolves.toEqual([
      expect.objectContaining({
        id: '1',
        fileId: '10',
        imageUrl: '/uploads/home-hero.jpg',
        position: 'HOME_HERO',
      }),
    ]);
    expect(prisma.banner.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { isActive: true, position: 'HOME_HERO' } }),
    );
  });

  it('creates a banner only from a BANNER upload and records audit data', async () => {
    const transaction = {
      file: { findUnique: jest.fn().mockResolvedValue({ purpose: 'BANNER' }) },
      banner: { create: jest.fn().mockResolvedValue(bannerRow) },
      auditLog: { create: jest.fn().mockResolvedValue({ id: 1n }) },
    };
    const idempotency = {
      execute: jest.fn(
        async (
          _subject: string,
          _key: string,
          _scope: string,
          callback: (tx: typeof transaction) => Promise<{ data: unknown }>,
        ) => (await callback(transaction)).data,
      ),
    } as unknown as IdempotencyService;
    const service = new BannersService({} as PrismaService, idempotency);

    await expect(
      service.create(
        { fileId: '10', position: 'HOME_HERO' },
        'banner-create-key-0001',
        { id: '2', role: UserRole.ADMIN },
      ),
    ).resolves.toEqual(expect.objectContaining({ id: '1', imageUrl: '/uploads/home-hero.jpg' }));
    expect(transaction.file.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 10 } }),
    );
    expect(transaction.auditLog.create).toHaveBeenCalledTimes(1);
  });
});
