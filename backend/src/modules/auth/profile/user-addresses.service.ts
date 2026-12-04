import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export interface UserAddressResponse {
  id: string;
  recipientName: string;
  phone: string;
  addressLine: string;
  isDefault: boolean;
}

@Injectable()
export class UserAddressesService {
  constructor(private readonly prisma: PrismaService) {}

  async listForUser(userId: number): Promise<UserAddressResponse[]> {
    const addresses = await this.prisma.userAddress.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        recipientName: true,
        phone: true,
        addressLine: true,
        isDefault: true,
      },
    });

    return addresses.map((address) => ({ ...address, id: String(address.id) }));
  }
}
