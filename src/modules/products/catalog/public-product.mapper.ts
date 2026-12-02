import { Prisma } from '@prisma/client';

export type PublicProductRecord = Prisma.ProductGetPayload<{
  include: { images: true };
}>;

export function toPublicProductResponse(product: PublicProductRecord) {
  return {
    id: String(product.id),
    name: product.name,
    slug: product.slug,
    baseCode: product.baseCode,
    categoryId: String(product.categoryId),
    price: Number(product.price),
    discountPercent: product.discountPercent,
    isNew: product.isNew,
    isBestSeller: product.isBestSeller,
    ...(product.description !== null
      ? { description: product.description }
      : {}),
    ...(product.productDetails !== null
      ? { productDetails: product.productDetails }
      : {}),
    status: product.status,
    imageFileIds: product.images.map((image) => String(image.fileId)),
    ...(product.images.some((image) => image.colorId !== null)
      ? {
          images: product.images.map((image) => ({
            fileId: String(image.fileId),
            colorId:
              image.colorId === null ? null : String(image.colorId),
            sortOrder: image.sortOrder,
          })),
        }
      : {}),
    version: product.version,
  };
}
