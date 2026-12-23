import { Type } from 'class-transformer';
import { IsBoolean, IsInt, Max, Min, ValidateIf } from 'class-validator';

const Optional = () => ValidateIf((_, value) => value !== undefined);

/** What a staff member may change on a variant: stock only. No price, no SKU. */
export class StockDto {
  @Optional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  stock_qty?: number;
  @Optional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10_000)
  low_stock_threshold?: number;
  @Optional() @IsBoolean() is_active?: boolean;
}
