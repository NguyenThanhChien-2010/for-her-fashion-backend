import { UserAddressesService } from './user-addresses.service';

describe('UserAddressesService', () => {
  it('returns only the current user addresses with IDs serialized as strings', async () => {
    const findMany = jest.fn().mockResolvedValue([
      {
        id: 12,
        recipientName: 'Nguyễn An',
        phone: '0901234567',
        addressLine: '12 Nguyễn Trãi',
        isDefault: true,
      },
    ]);
    const service = new UserAddressesService({ userAddress: { findMany } } as never);

    await expect(service.listForUser(7)).resolves.toEqual([
      {
        id: '12',
        recipientName: 'Nguyễn An',
        phone: '0901234567',
        addressLine: '12 Nguyễn Trãi',
        isDefault: true,
      },
    ]);
    expect(findMany).toHaveBeenCalledWith({
      where: { userId: 7 },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        recipientName: true,
        phone: true,
        addressLine: true,
        isDefault: true,
      },
    });
  });
});
