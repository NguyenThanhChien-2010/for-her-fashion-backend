import { readFileSync } from "node:fs";
import { join } from "node:path";
import { load } from "js-yaml";

interface OpenApiContract {
  openapi: string;
  info: { title: string; version: string };
  paths: Record<string, unknown>;
  components: {
    schemas: Record<string, { properties?: Record<string, unknown> }>;
  };
}

describe("OpenAPI contract", () => {
  const contractPath = join(
    process.cwd(),
    "..",
    "docs",
    "for-her-fashion-openapi.yaml",
  );
  const contract = load(readFileSync(contractPath, "utf8")) as OpenApiContract;

  it("loads the agreed contract and API paths", () => {
    expect(contract.openapi).toBe("3.0.3");
    expect(contract.info.version).toBe("1.0.2");
    expect(Object.keys(contract.paths).length).toBeGreaterThan(0);
  });

  it("describes M03 inventory filters and the UI row fields", () => {
    const inventoryPath = contract.paths["/admin/inventory"] as {
      get?: {
        parameters?: Array<{ name: string }>;
      };
    };
    const parameterNames = (inventoryPath.get?.parameters ?? []).map(
      (parameter) => parameter.name,
    );

    expect(parameterNames).toEqual(
      expect.arrayContaining([
        "stockStatus",
        "syncStatus",
        "lastConfirmedFrom",
        "lastConfirmedTo",
      ]),
    );
    expect(contract.components.schemas.Inventory.properties).toEqual(
      expect.objectContaining({
        productName: expect.any(Object),
        colorName: expect.any(Object),
        sizeCode: expect.any(Object),
        pendingEffectCount: expect.any(Object),
      }),
    );
  });

  it("documents productDetails for create, update and product responses", () => {
    expect(contract.components.schemas.Product.properties).toHaveProperty(
      "productDetails",
    );
    expect(contract.components.schemas.ProductCreate.properties).toHaveProperty(
      "productDetails",
    );
    expect(contract.components.schemas.ProductPatch.properties).toHaveProperty(
      "productDetails",
    );
  });

  it("keeps the M01 reset-password limits aligned with runtime validation", () => {
    const reset = contract.components.schemas.ResetPasswordRequest as {
      properties?: Record<string, { minLength?: number; maxLength?: number }>;
    };

    expect(reset.properties?.token).toMatchObject({
      minLength: 1,
      maxLength: 512,
    });
    expect(reset.properties?.password).toMatchObject({
      minLength: 8,
      maxLength: 128,
    });
    expect(reset.properties?.passwordConfirmation).toMatchObject({
      minLength: 8,
      maxLength: 128,
    });
  });

  it("documents every field returned by the shared M02 product mapper", () => {
    expect(contract.components.schemas.Product.properties).toEqual(
      expect.objectContaining({
        salePrice: expect.any(Object),
        isWishlisted: expect.any(Object),
        images: expect.any(Object),
        colors: expect.any(Object),
        availability: expect.any(Object),
      }),
    );
    expect(contract.components.schemas.ProductImage.properties).toEqual(
      expect.objectContaining({
        url: expect.objectContaining({ format: "uri-reference" }),
      }),
    );
  });

  it("documents displayable image URLs for public product reviews", () => {
    const publicReview = contract.components.schemas.PublicReview as {
      required?: string[];
      properties?: Record<
        string,
        { deprecated?: boolean; items?: { $ref?: string } }
      >;
    };

    expect(publicReview.required).toContain("images");
    expect(publicReview.properties?.imageFileIds).toMatchObject({
      deprecated: true,
    });
    expect(publicReview.properties?.images).toMatchObject({
      items: { $ref: "#/components/schemas/ReviewImage" },
    });
    expect(contract.components.schemas.ReviewImage.properties).toEqual(
      expect.objectContaining({
        fileId: expect.any(Object),
        url: expect.any(Object),
        mimeType: expect.any(Object),
      }),
    );
  });

  it("includes image URLs in both wishlist success examples", () => {
    type WishlistExampleResponse = {
      content?: {
        "application/json"?: {
          example?: {
            data?: {
              items?: Array<{ images?: Array<{ url?: string }> }>;
              images?: Array<{ url?: string }>;
            };
          };
        };
      };
    };

    const listPath = contract.paths["/me/wishlist"] as {
      get?: { responses?: Record<string, WishlistExampleResponse> };
    };
    const addPath = contract.paths["/me/wishlist/{productId}"] as {
      put?: { responses?: Record<string, WishlistExampleResponse> };
    };

    const listExample =
      listPath.get?.responses?.["200"]?.content?.["application/json"]?.example;
    const addExample =
      addPath.put?.responses?.["200"]?.content?.["application/json"]?.example;

    expect(listExample?.data?.items?.[0]?.images?.[0]?.url).toBe(
      "/uploads/product-10.jpg",
    );
    expect(addExample?.data?.images?.[0]?.url).toBe("/uploads/product-10.jpg");
  });

  it("documents the uploaded file URL and all supported upload purposes", () => {
    const upload = contract.components.schemas.Upload as {
      required?: string[];
      properties?: {
        url?: { format?: string };
        purpose?: { enum?: string[] };
      };
    };

    expect(upload.required).toContain("url");
    expect(upload.properties?.url).toMatchObject({ format: "uri-reference" });
    expect(upload.properties?.purpose?.enum).toContain("TAILORING_REFERENCE");

    const uploadPath = contract.paths["/uploads"] as {
      post?: {
        responses?: Record<
          string,
          {
            content?: {
              "application/json"?: {
                example?: { data?: { url?: string } };
              };
            };
          }
        >;
      };
    };
    expect(
      uploadPath.post?.responses?.["201"]?.content?.["application/json"]
        ?.example?.data?.url,
    ).toBe("/uploads/550e8400-e29b-41d4-a716-446655440000.jpg");
  });

  it("documents all M15 banner operations and display fields", () => {
    expect(contract.paths["/banners"]).toHaveProperty("get");
    expect(contract.paths["/admin/banners"]).toEqual(
      expect.objectContaining({
        get: expect.any(Object),
        post: expect.any(Object),
      }),
    );
    expect(contract.paths["/admin/banners/{bannerId}"]).toEqual(
      expect.objectContaining({
        get: expect.any(Object),
        patch: expect.any(Object),
        delete: expect.any(Object),
      }),
    );

    const banner = contract.components.schemas.Banner as {
      required?: string[];
      properties?: Record<string, unknown>;
    };
    expect(banner.required).toEqual(
      expect.arrayContaining([
        "fileId",
        "imageUrl",
        "position",
        "sortOrder",
        "isActive",
      ]),
    );
    expect(banner.properties).toEqual(
      expect.objectContaining({
        imageUrl: expect.any(Object),
        position: expect.any(Object),
      }),
    );

    const upload = contract.components.schemas.Upload as {
      properties?: { purpose?: { enum?: string[] } };
    };
    expect(upload.properties?.purpose?.enum).toContain("BANNER");
  });

  it("includes image URLs in product creation and buy-now success examples", () => {
    type ImageExampleResponse = {
      content?: {
        "application/json"?: {
          example?: {
            data?: {
              images?: Array<{ url?: string }>;
              items?: Array<{ images?: Array<{ url?: string }> }>;
            };
          };
        };
      };
    };

    const productsPath = contract.paths["/admin/products"] as {
      post?: { responses?: Record<string, ImageExampleResponse> };
    };
    const buyNowPath = contract.paths["/checkout/buy-now-contexts"] as {
      post?: { responses?: Record<string, ImageExampleResponse> };
    };

    const productExample =
      productsPath.post?.responses?.["201"]?.content?.["application/json"]
        ?.example;
    const buyNowExample =
      buyNowPath.post?.responses?.["201"]?.content?.["application/json"]
        ?.example;

    expect(productExample?.data?.images?.[0]?.url).toBe(
      "/uploads/product-10.jpg",
    );
    expect(buyNowExample?.data?.items?.[0]?.images?.[0]?.url).toBe(
      "/uploads/product-10.jpg",
    );
  });
});
