import type { Prisma } from '@prisma/client';

export const productImagesQuery = {
  orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
  select: {
    fileId: true,
    colorId: true,
    sortOrder: true,
    file: { select: { storageKey: true } },
  },
} satisfies Prisma.Product$imagesArgs;

type ProductImageRecord = Prisma.ProductImageGetPayload<{
  select: typeof productImagesQuery.select;
}>;

export function toProductImage({
  fileId,
  colorId,
  sortOrder,
  file,
}: ProductImageRecord) {
  return {
    fileId: String(fileId),
    colorId: colorId === null ? null : String(colorId),
    sortOrder,
    url: `/uploads/${file.storageKey}`,
  };
}
