import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { CustomerOrderParamsDto, CustomerOrderQueryDto } from './customer-order-query.dto';

describe('M06 customer order query DTO', () => {
  const pipe = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  });

  const query = (input: Record<string, unknown>) =>
    pipe.transform(input, { type: 'query', metatype: CustomerOrderQueryDto }) as Promise<CustomerOrderQueryDto>;
  const params = (input: Record<string, unknown>) =>
    pipe.transform(input, { type: 'param', metatype: CustomerOrderParamsDto }) as Promise<CustomerOrderParamsDto>;

  it('defaults to page 1 and limit 20', async () => {
    expect(await query({})).toMatchObject({ page: 1, limit: 20 });
  });

  it('transforms decimal strings', async () => {
    expect(await query({ page: '2', limit: '100' })).toMatchObject({ page: 2, limit: 100 });
  });

  it('keeps the default for an omitted limit', async () => {
    expect(await query({ page: '3' })).toMatchObject({ page: 3, limit: 20 });
  });

  it('accepts the supported page boundary', async () => {
    expect((await query({ page: '2147483647' })).page).toBe(2147483647);
  });

  it.each(['0', '-1', '1.5', '1e2', '0x10', '', ' ', '1\n', '2147483648', '9007199254740993', null, true, ['1'], {}])(
    'rejects invalid page %p', async (page) => {
      await expect(query({ page })).rejects.toBeInstanceOf(BadRequestException);
    },
  );

  it.each(['0', '101', '-1', '2.5', '1e1', '', null, ['20']])(
    'rejects invalid limit %p', async (limit) => {
      await expect(query({ limit })).rejects.toBeInstanceOf(BadRequestException);
    },
  );

  it.each(['userId', 'status', 'paymentStatus', 'q', 'createdFrom'])('rejects undeclared query field %s', async (key) => {
    await expect(query({ [key]: '1' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each(['1', '2147483647'])('accepts order ID %s', async (orderId) => {
    expect((await params({ orderId })).orderId).toBe(orderId);
  });

  it.each(['', '0', '-1', '01', '1.5', '1e2', '2147483648', '1\n', 'abc', 1, null, undefined, ['1']])(
    'rejects invalid order ID %p', async (orderId) => {
      await expect(params({ orderId })).rejects.toBeInstanceOf(BadRequestException);
    },
  );
});
