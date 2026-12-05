import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';

import type { Prisma } from '@prisma/client';

import {
  OrderShippingAddressService,
} from './order-shipping-address.service';

describe('M06 Order Shipping Address Service', () => {
  const service = new OrderShippingAddressService();

  const findUnique = jest.fn();
  const updateUser = jest.fn();
  const createOrder = jest.fn();
  const createQuote = jest.fn();

  const tx = {
    user: {
      findUnique,
      update: updateUser,
    },

    order: {
      create: createOrder,
    },

    checkoutQuote: {
      create: createQuote,
    },
  } as unknown as Prisma.TransactionClient;

  const userId = 7;

  const address = {
    recipientName: 'Local Customer',
    phone: '0901234567',
    addressLine: '12 Nguyen Trai',
    province: 'TP.HCM',
  };

  function makeUser() {
    return {
      id: userId,
      email: 'customer@example.test',
      emailVerifiedAt: new Date(),
      role: 'CUSTOMER',
      status: 'ACTIVE',
    };
  }

  beforeEach(() => {
    jest.resetAllMocks();

    findUnique.mockResolvedValue(
      makeUser(),
    );
  });

  afterEach(() => {
    expect(updateUser).not.toHaveBeenCalled();
    expect(createOrder).not.toHaveBeenCalled();
    expect(createQuote).not.toHaveBeenCalled();
  });

  it('SS-01 resolves shipping using verified account email', async () => {
    const result = await service.resolve(
      tx,
      userId,
      address,
    );

    expect(result).toEqual({
      ...address,
      email: 'customer@example.test',
      ward: null,
      district: null,
      postalCode: null,
    });

    expect(findUnique).toHaveBeenCalledTimes(1);

    expect(findUnique).toHaveBeenCalledWith({
      where: {
        id: userId,
      },

      select: {
        id: true,
        email: true,
        emailVerifiedAt: true,
        role: true,
        status: true,
      },
    });
  });

  it.each([
    0,
    -1,
    1.5,
    2_147_483_648,
    Number.NaN,
  ])('SS-02 rejects invalid user ID: %p', async (id) => {
    await expect(
      service.resolve(tx, id, address),
    ).rejects.toBeInstanceOf(
      UnauthorizedException,
    );

    expect(findUnique).not.toHaveBeenCalled();
  });

  it('SS-03 rejects missing authenticated account', async () => {
    findUnique.mockResolvedValue(null);

    await expect(
      service.resolve(tx, userId, address),
    ).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('SS-04 rejects mismatched account identity', async () => {
    findUnique.mockResolvedValue({
      ...makeUser(),
      id: 8,
    });

    await expect(
      service.resolve(tx, userId, address),
    ).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it.each([
    'STAFF',
    'ADMIN',
  ])('SS-05 rejects non-customer role: %s', async (role) => {
    findUnique.mockResolvedValue({
      ...makeUser(),
      role,
    });

    await expect(
      service.resolve(tx, userId, address),
    ).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it.each([
    'LOCKED',
    'PENDING_VERIFICATION',
  ])('SS-06 rejects inactive account: %s', async (status) => {
    findUnique.mockResolvedValue({
      ...makeUser(),
      status,
    });

    await expect(
      service.resolve(tx, userId, address),
    ).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('SS-07 rejects unverified account email', async () => {
    findUnique.mockResolvedValue({
      ...makeUser(),
      emailVerifiedAt: null,
    });

    await expect(
      service.resolve(tx, userId, address),
    ).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('SS-08 rejects client supplied email', async () => {
    await expect(
      service.resolve(tx, userId, {
        ...address,
        email: 'other@example.test',
      }),
    ).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('SS-09 rejects missing province', async () => {
    await expect(
      service.resolve(tx, userId, {
        recipientName: address.recipientName,
        phone: address.phone,
        addressLine: address.addressLine,
      }),
    ).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('SS-10 rejects invalid persisted email', async () => {
    findUnique.mockResolvedValue({
      ...makeUser(),
      email: 'invalid',
    });

    await expect(
      service.resolve(tx, userId, address),
    ).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('SS-11 preserves database errors', async () => {
    const error = new Error(
      'Database operation failed',
    );

    findUnique.mockRejectedValue(error);

    await expect(
      service.resolve(tx, userId, address),
    ).rejects.toBe(error);
  });

  it('SS-12 preserves optional shipping fields', async () => {
    const result = await service.resolve(
      tx,
      userId,
      {
        ...address,
        ward: 'Ben Thanh',
        district: 'District 1',
        postalCode: '700000',
      },
    );

    expect(result).toMatchObject({
      ward: 'Ben Thanh',
      district: 'District 1',
      postalCode: '700000',
    });
  });

  it('SS-13 does not mutate the supplied address', async () => {
    const input = Object.freeze({
      ...address,
    });

    const before = JSON.stringify(input);

    await service.resolve(tx, userId, input);

    expect(JSON.stringify(input)).toBe(before);
  });
});
