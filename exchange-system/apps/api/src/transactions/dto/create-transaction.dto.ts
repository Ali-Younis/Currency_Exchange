import {
  IsIn, IsUUID, IsDateString, IsNumberString, IsNotEmpty, IsOptional, IsString, MaxLength, IsEmail,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { IsValidPhone } from '../../common/validators/phone.validator';
import { TransactionType } from '@exchange/shared';

export class CreateTransactionDto {
  @IsIn(['BUY', 'SELL', 'CROSS'])
  type!: TransactionType;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  customerName!: string;

  // Optional: treat a blank/whitespace value (as sent by the web form when
  // the field is left empty) as omitted, so @IsEmail does not reject it.
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() || undefined : value,
  )
  @IsOptional()
  @IsEmail()
  @MaxLength(255)
  customerEmail?: string;

  @IsValidPhone()
  customerPhone!: string;

  @IsUUID()
  currencyInId!: string;

  @IsNumberString()
  @IsNotEmpty()
  amountIn!: string;

  @IsUUID()
  currencyOutId!: string;

  @IsNumberString()
  @IsNotEmpty()
  amountOut!: string;

  @IsNumberString()
  @IsNotEmpty()
  rateApplied!: string;

  @IsDateString()
  sessionDate!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @IsOptional()
  @IsNumberString()
  commission1?: string;

  @IsOptional()
  @IsNumberString()
  commission2?: string;
}
