import 'reflect-metadata';

import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CheckoutQuoteDto } from './checkout-quote.dto';

const validRequest = {
checkoutContextId: '1',
address: {
recipientName: 'Customer M06 Test',
phone: '0901234567',
addressLine: 'Ho Chi Minh City',
province: 'TP.HCM',
},
paymentMethod: 'COD',
promotionType: 'NONE',
};

function validate(body: Record<string, unknown>) {
return validateSync(
plainToInstance(CheckoutQuoteDto, body),
{
whitelist: true,
forbidNonWhitelisted: true,
},
);
}

describe('M06 CheckoutQuoteDto', () => {
it('01 accepts COD without promotion', () => {
expect(validate(validRequest)).toEqual([]);
});

it('02 accepts MOMO with member promotion', () => {
expect(
validate({
...validRequest,
paymentMethod: 'MOMO',
promotionType: 'MEMBER',
voucherCode: null,
}),
).toEqual([]);
});

it('03 accepts voucher promotion', () => {
expect(
validate({
...validRequest,
promotionType: 'VOUCHER',
voucherCode: 'FORHER10',
}),
).toEqual([]);
});

it('04 accepts birthday promotion', () => {
expect(
validate({
...validRequest,
promotionType: 'BIRTHDAY',
}),
).toEqual([]);
});

it('05 rejects numeric context ID', () => {
expect(
validate({
...validRequest,
checkoutContextId: 1,
}).length,
).toBeGreaterThan(0);
});

it('06 rejects zero context ID', () => {
expect(
validate({
...validRequest,
checkoutContextId: '0',
}).length,
).toBeGreaterThan(0);
});

it('07 rejects context ID beyond Int32', () => {
expect(
validate({
...validRequest,
checkoutContextId: '2147483648',
}).length,
).toBeGreaterThan(0);
});

it('08 rejects missing address', () => {
expect(
validate({
...validRequest,
address: undefined,
}).length,
).toBeGreaterThan(0);
});

it('09 rejects null address', () => {
expect(
validate({
...validRequest,
address: null,
}).length,
).toBeGreaterThan(0);
});

it('10 rejects array address', () => {
expect(
validate({
...validRequest,
address: [validRequest.address],
}).length,
).toBeGreaterThan(0);
});

it('11 rejects blank recipient name', () => {
expect(
validate({
...validRequest,
address: {
...validRequest.address,
recipientName: '   ',
},
}).length,
).toBeGreaterThan(0);
});

it('12 rejects invalid phone number', () => {
expect(
validate({
...validRequest,
address: {
...validRequest.address,
phone: 'abc123',
},
}).length,
).toBeGreaterThan(0);
});

it('13 rejects empty address line', () => {
expect(
validate({
...validRequest,
address: {
...validRequest.address,
addressLine: '',
},
}).length,
).toBeGreaterThan(0);
});

it('14 rejects unsupported payment method', () => {
expect(
validate({
...validRequest,
paymentMethod: 'BANK_TRANSFER',
}).length,
).toBeGreaterThan(0);
});

it('15 rejects unsupported promotion type', () => {
expect(
validate({
...validRequest,
promotionType: 'FREE',
}).length,
).toBeGreaterThan(0);
});

it('16 rejects numeric voucher code', () => {
expect(
validate({
...validRequest,
voucherCode: 123,
}).length,
).toBeGreaterThan(0);
});

it('17 rejects client supplied total amount', () => {
expect(
validate({
...validRequest,
totalAmount: 1,
}).length,
).toBeGreaterThan(0);
});

it('18 rejects unknown nested address field', () => {
expect(
validate({
...validRequest,
address: {
...validRequest.address,
unexpectedField: 'test',
},
}).length,
).toBeGreaterThan(0);
});
});
