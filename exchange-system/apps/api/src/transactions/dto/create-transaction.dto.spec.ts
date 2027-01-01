import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateTransactionDto } from './create-transaction.dto';

const basePayload = {
  type: 'BUY',
  customerName: 'Test Customer',
  customerPhone: '+447911123456',
  currencyInId: '11111111-1111-4111-8111-111111111111',
  amountIn: '100',
  currencyOutId: '22222222-2222-4222-8222-222222222222',
  amountOut: '80',
  rateApplied: '1.25',
  sessionDate: '2026-12-31',
};

async function validatePayload(payload: Record<string, unknown>) {
  const dto = plainToInstance(CreateTransactionDto, payload);
  const errors = await validate(dto);
  return { dto, errors };
}

describe('CreateTransactionDto customerEmail', () => {
  it.each([
    ['omitted', undefined],
    ['empty string', ''],
    ['whitespace only', '   '],
  ])('accepts %s customer email as optional', async (_label, customerEmail) => {
    const { dto, errors } = await validatePayload({
      ...basePayload,
      ...(customerEmail === undefined ? {} : { customerEmail }),
    });

    expect(errors).toHaveLength(0);
    expect(dto.customerEmail).toBeUndefined();
  });

  it('accepts and trims a valid customer email', async () => {
    const { dto, errors } = await validatePayload({
      ...basePayload,
      customerEmail: '  customer@example.com  ',
    });

    expect(errors).toHaveLength(0);
    expect(dto.customerEmail).toBe('customer@example.com');
  });

  it('still rejects an invalid customer email', async () => {
    const { errors } = await validatePayload({
      ...basePayload,
      customerEmail: 'not-an-email',
    });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('customerEmail');
    expect(errors[0].constraints).toHaveProperty('isEmail');
  });
});
