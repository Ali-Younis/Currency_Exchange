import { Type } from 'class-transformer';
import {
  IsArray, IsNumberString, IsOptional, IsString, IsUUID, MaxLength, ValidateNested,
} from 'class-validator';

export class SetSafeEntryDto {
  @IsUUID()
  currencyId!: string;

  @IsNumberString()
  amount!: string;
}

export class SetSafeDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SetSafeEntryDto)
  entries!: SetSafeEntryDto[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
