import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';

interface OpenApiContract {
  openapi: string;
  info: { title: string; version: string };
  paths: Record<string, unknown>;
  components: {
    schemas: Record<string, { properties?: Record<string, unknown> }>;
  };
}

describe('OpenAPI contract', () => {
  const contractPath = join(process.cwd(), 'docs', 'for-her-fashion-openapi.yaml');
  const contract = load(readFileSync(contractPath, 'utf8')) as OpenApiContract;

  it('loads the agreed contract and API paths', () => {
    expect(contract.openapi).toBe('3.0.3');
    expect(contract.info.version).toBe('1.0.2');
    expect(Object.keys(contract.paths).length).toBeGreaterThan(0);
  });

  it('describes M03 inventory filters and the UI row fields', () => {
    const inventoryPath = contract.paths['/admin/inventory'] as {
      get?: {
        parameters?: Array<{ name: string }>;
      };
    };
    const parameterNames = (inventoryPath.get?.parameters ?? []).map(
      (parameter) => parameter.name,
    );

    expect(parameterNames).toEqual(
      expect.arrayContaining([
        'stockStatus',
        'syncStatus',
        'lastConfirmedFrom',
        'lastConfirmedTo',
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

  it('documents productDetails for create, update and product responses', () => {
    expect(contract.components.schemas.Product.properties).toHaveProperty(
      'productDetails',
    );
    expect(contract.components.schemas.ProductCreate.properties).toHaveProperty(
      'productDetails',
    );
    expect(contract.components.schemas.ProductPatch.properties).toHaveProperty(
      'productDetails',
    );
  });

  it('keeps the M01 reset-password limits aligned with runtime validation', () => {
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

  it('documents every field returned by the shared M02 product mapper', () => {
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
        url: expect.objectContaining({ format: 'uri-reference' }),
      }),
    );
  });
});
