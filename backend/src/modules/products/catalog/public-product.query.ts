import { Prisma } from '@prisma/client';

export function buildPublicProductInclude(userId?: number) {
  return {
    images: {
      orderBy: [
        { sortOrder: Prisma.SortOrder.asc },
        { id: Prisma.SortOrder.asc },
      ],
      include: {
        file: {
          select: { storageKey: true },
        },
      },
    },
    variants: {
      where: { isActive: true },
      select: {
        colorId: true,
        color: {
          select: {
            id: true,
            name: true,
            hex: true,
          },
        },
        inventory: {
          select: {
            quantity: true,
            syncStatus: true,
          },
        },
      },
    },
    ...(userId === undefined
      ? {}
      : {
          wishlist: {
            where: { userId },
            select: { userId: true },
          },
        }),
  } satisfies Prisma.ProductInclude;
}
