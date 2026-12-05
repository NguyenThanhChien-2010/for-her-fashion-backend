import { Prisma } from '@prisma/client';
import { cleanupM06BaseFixture } from './m06-test-fixture.cleanup';
import { createM06TestPrismaClient, requireM06TestDatabaseUrl } from './m06-test-database.guard';
import type { M06BaseFixture } from './m06-test-fixture.builder';

jest.mock('./m06-test-database.guard', () => ({
  createM06TestPrismaClient: jest.fn(),
  requireM06TestDatabaseUrl: jest.fn(),
}));

const contract = [
  {"parentTable":"categories","parentColumn":"id","childTable":"categories","childColumn":"parentId","deleteRule":"SET NULL","constraintName":"categories_parentId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"categories","parentColumn":"id","childTable":"products","childColumn":"categoryId","deleteRule":"RESTRICT","constraintName":"products_categoryId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"checkout_contexts","parentColumn":"id","childTable":"checkout_quotes","childColumn":"contextId","deleteRule":"RESTRICT","constraintName":"checkout_quotes_contextId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"checkout_quotes","parentColumn":"id","childTable":"orders","childColumn":"checkoutQuoteId","deleteRule":"SET NULL","constraintName":"orders_checkoutQuoteId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"color_groups","parentColumn":"id","childTable":"colors","childColumn":"groupId","deleteRule":"RESTRICT","constraintName":"colors_groupId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"colors","parentColumn":"id","childTable":"product_images","childColumn":"colorId","deleteRule":"SET NULL","constraintName":"product_images_colorId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"colors","parentColumn":"id","childTable":"product_variants","childColumn":"colorId","deleteRule":"RESTRICT","constraintName":"product_variants_colorId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"files","parentColumn":"id","childTable":"banners","childColumn":"fileId","deleteRule":"RESTRICT","constraintName":"banners_fileId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"files","parentColumn":"id","childTable":"product_images","childColumn":"fileId","deleteRule":"RESTRICT","constraintName":"product_images_fileId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"files","parentColumn":"id","childTable":"refund_attempts","childColumn":"evidenceFileId","deleteRule":"SET NULL","constraintName":"refund_attempts_evidenceFileId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"files","parentColumn":"id","childTable":"return_request_images","childColumn":"fileId","deleteRule":"RESTRICT","constraintName":"return_request_images_fileId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"files","parentColumn":"id","childTable":"review_images","childColumn":"fileId","deleteRule":"RESTRICT","constraintName":"review_images_fileId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"product_variants","parentColumn":"id","childTable":"buy_now_sessions","childColumn":"variantId","deleteRule":"RESTRICT","constraintName":"buy_now_sessions_variantId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"product_variants","parentColumn":"id","childTable":"cart_items","childColumn":"variantId","deleteRule":"RESTRICT","constraintName":"cart_items_variantId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"product_variants","parentColumn":"id","childTable":"inventories","childColumn":"variantId","deleteRule":"CASCADE","constraintName":"inventories_variantId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"product_variants","parentColumn":"id","childTable":"inventory_adjustments","childColumn":"variantId","deleteRule":"RESTRICT","constraintName":"inventory_adjustments_variantId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"product_variants","parentColumn":"id","childTable":"inventory_movements","childColumn":"variantId","deleteRule":"RESTRICT","constraintName":"inventory_movements_variantId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"product_variants","parentColumn":"id","childTable":"order_items","childColumn":"variantId","deleteRule":"RESTRICT","constraintName":"order_items_variantId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"product_variants","parentColumn":"id","childTable":"pending_inventory_effects","childColumn":"variantId","deleteRule":"RESTRICT","constraintName":"pending_inventory_effects_variantId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"products","parentColumn":"id","childTable":"product_images","childColumn":"productId","deleteRule":"CASCADE","constraintName":"product_images_productId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"products","parentColumn":"id","childTable":"product_rating_stats","childColumn":"productId","deleteRule":"CASCADE","constraintName":"product_rating_stats_productId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"products","parentColumn":"id","childTable":"product_variants","childColumn":"productId","deleteRule":"CASCADE","constraintName":"product_variants_productId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"products","parentColumn":"id","childTable":"recently_viewed_products","childColumn":"productId","deleteRule":"CASCADE","constraintName":"recently_viewed_products_productId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"products","parentColumn":"id","childTable":"reviews","childColumn":"productId","deleteRule":"RESTRICT","constraintName":"reviews_productId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"products","parentColumn":"id","childTable":"wishlist_items","childColumn":"productId","deleteRule":"CASCADE","constraintName":"wishlist_items_productId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"sizes","parentColumn":"code","childTable":"product_variants","childColumn":"sizeCode","deleteRule":"RESTRICT","constraintName":"product_variants_sizeCode_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"sizes","parentColumn":"code","childTable":"size_chart_rows","childColumn":"sizeCode","deleteRule":"RESTRICT","constraintName":"size_chart_rows_sizeCode_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"users","parentColumn":"id","childTable":"auth_sessions","childColumn":"userId","deleteRule":"CASCADE","constraintName":"auth_sessions_userId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"users","parentColumn":"id","childTable":"auth_tokens","childColumn":"userId","deleteRule":"CASCADE","constraintName":"auth_tokens_userId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"users","parentColumn":"id","childTable":"buy_now_sessions","childColumn":"userId","deleteRule":"CASCADE","constraintName":"buy_now_sessions_userId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"users","parentColumn":"id","childTable":"carts","childColumn":"userId","deleteRule":"CASCADE","constraintName":"carts_userId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"users","parentColumn":"id","childTable":"checkout_contexts","childColumn":"userId","deleteRule":"RESTRICT","constraintName":"checkout_contexts_userId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"users","parentColumn":"id","childTable":"loyalty_entries","childColumn":"userId","deleteRule":"SET NULL","constraintName":"loyalty_entries_userId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"users","parentColumn":"id","childTable":"member_profiles","childColumn":"userId","deleteRule":"SET NULL","constraintName":"member_profiles_userId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"users","parentColumn":"id","childTable":"orders","childColumn":"userId","deleteRule":"RESTRICT","constraintName":"orders_userId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"users","parentColumn":"id","childTable":"recently_viewed_products","childColumn":"userId","deleteRule":"CASCADE","constraintName":"recently_viewed_products_userId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"users","parentColumn":"id","childTable":"return_requests","childColumn":"userId","deleteRule":"RESTRICT","constraintName":"return_requests_userId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"users","parentColumn":"id","childTable":"reviews","childColumn":"userId","deleteRule":"RESTRICT","constraintName":"reviews_userId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"users","parentColumn":"id","childTable":"tailoring_requests","childColumn":"userId","deleteRule":"RESTRICT","constraintName":"tailoring_requests_userId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"users","parentColumn":"id","childTable":"user_addresses","childColumn":"userId","deleteRule":"CASCADE","constraintName":"user_addresses_userId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
  {"parentTable":"users","parentColumn":"id","childTable":"wishlist_items","childColumn":"userId","deleteRule":"CASCADE","constraintName":"wishlist_items_userId_fkey","updateRule":"CASCADE","childSchema":"for_her_fashion_m06_test"},
];
const marker = 'BE04-M06-TEST-A1234567';
const fixture: M06BaseFixture = {
  runId: 'A1234567', marker, userId: 11, addressId: 12,
  customerName: `${marker} Customer`, email: `${marker.toLowerCase()}@example.invalid`,
  phone: '0900000000', categoryId: 13, colorGroupId: 14, productId: 15,
  productName: `${marker} Product`, sizeCode: 'TA1234567', unitPrice: 350000,
  productDiscountPercent: 0,
  variants: ['Red', 'Blue'].map((color, i) => ({
    variantId: 21 + i, colorId: 31 + i, colorName: `${marker} ${color}`,
    sku: `${marker}-${color}`, sizeCode: 'TA1234567', fileId: 41 + i,
    productImageId: 51 + i, storageKey: `${marker.toLowerCase()}/${color.toLowerCase()}.jpg`,
    initialQuantity: 20, initialInventoryVersion: 1,
  })),
};
const f = fixture;
const createClient = jest.mocked(createM06TestPrismaClient);
const requireUrl = jest.mocked(requireM06TestDatabaseUrl);
const url = 'mysql://be04_test:synthetic@127.0.0.1:3308/for_her_fashion_m06_test';
const envKeys = ['BE04_M06_ALLOW_TEST_WRITES', 'BE04_M06_ALLOW_TEST_CLEANUP'] as const;
const previous = envKeys.map(key => process.env[key]);

function delegate(rows: unknown[], count = rows.length) {
  return {
    findUnique: jest.fn().mockResolvedValue(rows[0] ?? null),
    findMany: jest.fn().mockResolvedValue(rows),
    count: jest.fn().mockResolvedValue(0),
    deleteMany: jest.fn().mockResolvedValue({ count }),
  };
}

function setup() {
  const tx = {
    user: delegate([{ id: f.userId, email: f.email, fullName: f.customerName, role: 'CUSTOMER' }]),
    userAddress: delegate([{ id: f.addressId, recipientName: f.customerName, phone: f.phone }]),
    category: delegate([{ id: f.categoryId, name: `${marker} Category`, slug: `${marker.toLowerCase()}-category` }]),
    colorGroup: delegate([{ id: f.colorGroupId, name: `${marker} Colors` }]),
    color: delegate(f.variants.map(v => ({ id: v.colorId, name: v.colorName }))),
    size: delegate([{ code: f.sizeCode, name: `${marker} Size`, skuSuffix: f.sizeCode }]),
    product: delegate([{ id: f.productId, name: f.productName, baseCode: marker }]),
    productVariant: delegate(f.variants.map(v => ({ id: v.variantId, productId: f.productId, colorId: v.colorId, sku: v.sku, sizeCode: f.sizeCode }))),
    file: delegate(f.variants.map(v => ({ id: v.fileId, storageKey: v.storageKey, purpose: 'PRODUCT_IMAGE' }))),
    productImage: delegate(f.variants.map(v => ({ id: v.productImageId, productId: f.productId, colorId: v.colorId, fileId: v.fileId }))),
    inventory: delegate(f.variants.map(v => ({ variantId: v.variantId, quantity: 20, sourceQuantity: 20, version: 1 }))),
    order: delegate([]), orderItem: delegate([]), inventoryMovement: delegate([]),
    pendingInventoryEffect: delegate([]), idempotencyKey: delegate([]), memberProfile: delegate([]),
    checkoutContext: delegate([{ id: 61 }]), checkoutQuote: delegate([{ id: 71 }]),
    $queryRaw: jest.fn(),
  };
  const settings = [{ databaseName: 'for_her_fashion_m06_test', foreignKeyChecks: 1n }];
  const metadata = contract.map(row => ({ ...row }));
  const queries: { sql: string; values: unknown[] }[] = [];
  let dependency: { table: string; column: string; ids: unknown[] } | undefined;
  tx.$queryRaw.mockImplementation((query: TemplateStringsArray | Prisma.Sql, ...values: unknown[]) => {
    const sql = 'sql' in query ? query.sql : query.join('?');
    const params: unknown[] = 'values' in query && 'sql' in query ? query.values : values;
    queries.push({ sql, values: params });
    if (sql.includes('@@SESSION.foreign_key_checks')) return Promise.resolve(settings);
    if (sql.includes('information_schema.KEY_COLUMN_USAGE')) return Promise.resolve(metadata);
    if (!sql.includes('SELECT COUNT(*) AS rowCount')) throw new Error('Unexpected SQL');
    const blocked = dependency && sql.includes('`' + dependency.table + '`') && sql.includes('`' + dependency.column + '`') && JSON.stringify(params) === JSON.stringify(dependency.ids);
    return Promise.resolve([{ rowCount: blocked ? 1n : 0n }]);
  });
  const disconnect = jest.fn().mockResolvedValue(undefined);
  const transaction = jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx));
  createClient.mockResolvedValue({ $transaction: transaction, $disconnect: disconnect } as unknown as Awaited<ReturnType<typeof createM06TestPrismaClient>>);
  return { tx, settings, metadata, queries, disconnect, transaction,
    block(table: string, column: string, ids: unknown[]) { dependency = { table, column, ids }; },
  };
}

beforeEach(() => {
  jest.resetAllMocks();
  requireUrl.mockReturnValue(url);
  for (const key of envKeys) process.env[key] = 'YES';
});
afterEach(() => {
  envKeys.forEach((key, i) => {
    if (previous[i] === undefined) delete process.env[key];
    else process.env[key] = previous[i];
  });
});

describe('M06 cleanup safety (mock only)', () => {
  it('rejects invalid marker before connection', async () => {
    await expect(cleanupM06BaseFixture({ ...f, marker: 'wrong' })).rejects.toThrow('invalid fixture identity');
    expect(createClient).not.toHaveBeenCalled();
  });
  it.each(envKeys)('requires %s', async key => {
    delete process.env[key];
    await expect(cleanupM06BaseFixture(f)).rejects.toThrow('not authorized');
    expect(createClient).not.toHaveBeenCalled();
  });
  it('propagates database guard rejection', async () => {
    requireUrl.mockImplementation(() => { throw new Error('unsafe URL'); });
    await expect(cleanupM06BaseFixture(f)).rejects.toThrow('unsafe URL');
    expect(createClient).not.toHaveBeenCalled();
  });
  it('rejects unsafe transaction database', async () => {
    const s = setup(); s.settings[0].databaseName = 'for_her_fashion_dev';
    await expect(cleanupM06BaseFixture(f)).rejects.toThrow('unsafe transaction database');
    expect(s.tx.checkoutQuote.deleteMany).not.toHaveBeenCalled();
    expect(s.disconnect).toHaveBeenCalledTimes(1);
  });
  it('rejects disabled foreign key checks', async () => {
    const s = setup(); s.settings[0].foreignKeyChecks = 0n;
    await expect(cleanupM06BaseFixture(f)).rejects.toThrow('unsafe transaction database');
    expect(s.tx.checkoutQuote.deleteMany).not.toHaveBeenCalled();
  });
  it.each(['missing', 'extra', 'deleteRule', 'updateRule', 'crossSchema'])('rejects FK change: %s', async change => {
    const s = setup();
    if (change === 'missing') s.metadata.pop();
    if (change === 'extra') s.metadata.push({ ...s.metadata[0] });
    if (change === 'deleteRule') s.metadata[0].deleteRule = 'CASCADE';
    if (change === 'updateRule') s.metadata[0].updateRule = 'RESTRICT';
    if (change === 'crossSchema') s.metadata[0].childSchema = 'other_db';
    await expect(cleanupM06BaseFixture(f)).rejects.toThrow(change === 'crossSchema' ? 'cross-schema foreign key' : 'foreign key contract changed');
    expect(s.tx.checkoutQuote.deleteMany).not.toHaveBeenCalled();
    expect(s.disconnect).toHaveBeenCalledTimes(1);
  });
  it('rejects wrong customer', async () => {
    const s = setup(); s.tx.user.findUnique.mockResolvedValue(null);
    await expect(cleanupM06BaseFixture(f)).rejects.toThrow('customer ownership');
    expect(s.tx.$queryRaw).not.toHaveBeenCalled();
  });
  it('rejects modified inventory', async () => {
    const s = setup(); s.tx.inventory.findMany.mockResolvedValue([]);
    await expect(cleanupM06BaseFixture(f)).rejects.toThrow('inventory changed');
    expect(s.tx.checkoutQuote.deleteMany).not.toHaveBeenCalled();
  });
  it.each(['order', 'orderItem', 'inventoryMovement', 'pendingInventoryEffect', 'idempotencyKey', 'memberProfile'] as const)('rejects activity in %s', async model => {
    const s = setup(); s.tx[model].count.mockResolvedValue(1);
    await expect(cleanupM06BaseFixture(f)).rejects.toThrow('order or membership activity detected');
    expect(s.tx.checkoutQuote.deleteMany).not.toHaveBeenCalled();
  });
  it('rejects mismatched deletion count', async () => {
    const s = setup(); s.tx.checkoutQuote.deleteMany.mockResolvedValue({ count: 0 });
    await expect(cleanupM06BaseFixture(f)).rejects.toThrow('checkoutQuote deletion count mismatch');
    expect(s.tx.checkoutContext.deleteMany).not.toHaveBeenCalled();
    expect(s.disconnect).toHaveBeenCalledTimes(1);
  });
  const cases = [
    ["categories", "parentId", [13], "category"],
    ["products", "categoryId", [13], "category"],
    ["checkout_quotes", "contextId", [61], "checkoutContext"],
    ["orders", "checkoutQuoteId", [71], "checkoutQuote"],
    ["colors", "groupId", [14], "colorGroup"],
    ["product_images", "colorId", [31, 32], "color"],
    ["product_variants", "colorId", [31, 32], "color"],
    ["banners", "fileId", [41, 42], "file"],
    ["product_images", "fileId", [41, 42], "file"],
    ["refund_attempts", "evidenceFileId", [41, 42], "file"],
    ["return_request_images", "fileId", [41, 42], "file"],
    ["review_images", "fileId", [41, 42], "file"],
    ["buy_now_sessions", "variantId", [21, 22], "productVariant"],
    ["cart_items", "variantId", [21, 22], "productVariant"],
    ["inventories", "variantId", [21, 22], "productVariant"],
    ["inventory_adjustments", "variantId", [21, 22], "productVariant"],
    ["inventory_movements", "variantId", [21, 22], "productVariant"],
    ["order_items", "variantId", [21, 22], "productVariant"],
    ["pending_inventory_effects", "variantId", [21, 22], "productVariant"],
    ["product_images", "productId", [15], "product"],
    ["product_rating_stats", "productId", [15], "product"],
    ["product_variants", "productId", [15], "product"],
    ["recently_viewed_products", "productId", [15], "product"],
    ["reviews", "productId", [15], "product"],
    ["wishlist_items", "productId", [15], "product"],
    ["product_variants", "sizeCode", ["TA1234567"], "size"],
    ["size_chart_rows", "sizeCode", ["TA1234567"], "size"],
    ["auth_sessions", "userId", [11], "user"],
    ["auth_tokens", "userId", [11], "user"],
    ["buy_now_sessions", "userId", [11], "user"],
    ["carts", "userId", [11], "user"],
    ["checkout_contexts", "userId", [11], "user"],
    ["loyalty_entries", "userId", [11], "user"],
    ["member_profiles", "userId", [11], "user"],
    ["orders", "userId", [11], "user"],
    ["recently_viewed_products", "userId", [11], "user"],
    ["return_requests", "userId", [11], "user"],
    ["reviews", "userId", [11], "user"],
    ["tailoring_requests", "userId", [11], "user"],
    ["user_addresses", "userId", [11], "user"],
    ["wishlist_items", "userId", [11], "user"],
  ] as const;
  it.each(cases)('blocks remaining %s.%s before deleting parent', async (table, column, ids, model) => {
    const s = setup(); s.block(table, column, [...ids]);
    await expect(cleanupM06BaseFixture(f)).rejects.toThrow(`remaining dependency ${table}.${column}`);
    expect(s.tx[model].deleteMany).not.toHaveBeenCalled();
    expect(s.disconnect).toHaveBeenCalledTimes(1);
  });
  it('checks all FK dependencies and returns exact direct deletion count', async () => {
    const s = setup();
    const result = await cleanupM06BaseFixture(f);
    expect(result.totalDeleted).toBe(18);
    expect(Object.keys(result.deleted)).toHaveLength(13);
    expect(s.queries.filter(q => q.sql.includes('SELECT COUNT(*) AS rowCount'))).toHaveLength(41);
    expect(s.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000 });
    expect(s.disconnect).toHaveBeenCalledTimes(1);
    expect(s.tx.user.deleteMany).toHaveBeenCalledWith({ where: { id: f.userId, email: f.email, fullName: f.customerName } });
  });
});
