import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNumber,
  IsString,
  IsUrl,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  AGE_GROUPS,
  SPORT_TYPES,
  PRODUCT_CATEGORIES,
  REVIEW_STATUSES,
} from '../seller.logic';

/** Skips validation only when the field is absent; null is still checked. */
const Optional = () => ValidateIf((_, value) => value !== undefined);
/** Absent or null passes (null clears the field). */
const Clearable = () =>
  ValidateIf((_, value) => value !== undefined && value !== null);

const HTTPS = { protocols: ['https'] as string[], require_protocol: true };
const trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

export const PRODUCT_STATUS_FILTERS = [...REVIEW_STATUSES, 'archived'] as const;

export class ApplyDto {
  @trim() @IsString() @Length(2, 80) name!: string;
  @Optional() @trim() @IsString() @MaxLength(80) city?: string;
  @Optional() @trim() @IsString() @MaxLength(80) state?: string;
  @Optional() @trim() @IsEmail() @MaxLength(120) contact_email?: string;
}

export class UpdateProfileDto {
  @Optional() @trim() @IsString() @Length(2, 80) name?: string;
  @Clearable() @trim() @IsString() @MaxLength(2000) description?: string | null;
  @Clearable() @IsUrl(HTTPS) @MaxLength(500) logo_url?: string | null;
  @Clearable() @IsUrl(HTTPS) @MaxLength(500) banner_url?: string | null;
  @Clearable() @IsUrl(HTTPS) @MaxLength(300) website_url?: string | null;
  @Clearable() @trim() @IsEmail() @MaxLength(120) contact_email?: string | null;
  @Clearable() @trim() @IsString() @MaxLength(80) city?: string | null;
  @Clearable() @trim() @IsString() @MaxLength(80) state?: string | null;
  @Clearable() @trim() @IsString() @MaxLength(80) ships_from_city?:
    string | null;
  @Clearable() @trim() @IsString() @MaxLength(80) ships_from_state?:
    string | null;
  @Clearable() @trim() @IsString() @MaxLength(3000) return_policy?:
    string | null;
  @Clearable() @trim() @IsString() @MaxLength(3000) shipping_policy?:
    string | null;
}

export class ListProductsQueryDto {
  @Optional() @trim() @IsString() @MaxLength(80) q?: string;
  @Optional() @IsIn(PRODUCT_STATUS_FILTERS) status?: string;
  /** Only products running low or sold out. */
  @Optional() @IsIn(['low']) stock?: string;
  @Optional() @Type(() => Number) @IsInt() @Min(1) @Max(10000) page?: number;
  @Optional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

export class PageQueryDto {
  @Optional() @IsString() @MaxLength(30) status?: string;
  @Optional() @Type(() => Number) @IsInt() @Min(1) @Max(10000) page?: number;
  @Optional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

export class OverviewQueryDto {
  @Optional() @Type(() => Number) @IsInt() @Min(7) @Max(90) days?: number;
}

/** Whole rupees. Capped at one crore, far above any sports-gear price. */
const MAX_PRICE = 10_000_000;

class ProductFields {
  @Clearable() @trim() @IsString() @MaxLength(5000) description?: string | null;
  @Clearable() @trim() @IsString() @MaxLength(60) brand?: string | null;
  @Clearable() @Type(() => Number) @IsInt() @Min(0) @Max(MAX_PRICE) mrp_inr?:
    number | null;
  @Optional()
  @IsArray()
  @ArrayMaxSize(8)
  @IsUrl(HTTPS, { each: true })
  @MaxLength(500, { each: true })
  image_urls?: string[];
  @Clearable() @IsUrl(HTTPS) @MaxLength(500) external_url?: string | null;
  @Optional() @IsIn(['external_link', 'checkout']) purchase_mode?: string;
  @Optional()
  @IsArray()
  @ArrayMaxSize(14)
  @IsIn(SPORT_TYPES, { each: true })
  sport_types?: string[];
  @Optional()
  @IsArray()
  @ArrayMaxSize(10)
  @Matches(/^[a-z0-9][a-z0-9_-]{0,59}$/, { each: true })
  discipline_slugs?: string[];
  @Optional()
  @IsArray()
  @ArrayMaxSize(6)
  @IsIn(AGE_GROUPS, { each: true })
  age_categories?: string[];
  @Clearable()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  weight_grams?: number | null;
  @Clearable()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(40)
  gst_rate?: number | null;
  @Clearable()
  @trim()
  @Matches(/^[0-9]{4,8}$/, { message: 'HSN code is 4 to 8 digits' })
  hsn_code?: string | null;
}

export class CreateProductDto extends ProductFields {
  @trim() @IsString() @Length(3, 120) title!: string;
  @IsIn(PRODUCT_CATEGORIES) category!: string;
  @Type(() => Number) @IsInt() @Min(0) @Max(MAX_PRICE) price_inr!: number;
}

export class UpdateProductDto extends ProductFields {
  @Optional() @trim() @IsString() @Length(3, 120) title?: string;
  @Optional() @IsIn(PRODUCT_CATEGORIES) category?: string;
  @Optional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_PRICE)
  price_inr?: number;
}

const SKU = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;

class VariantFields {
  @Clearable() @trim() @IsString() @MaxLength(40) option_size?: string | null;
  @Clearable() @trim() @IsString() @MaxLength(40) option_color?: string | null;
  @Clearable() @Type(() => Number) @IsInt() @Min(0) @Max(MAX_PRICE) price_inr?:
    number | null;
  @Clearable() @Type(() => Number) @IsInt() @Min(0) @Max(MAX_PRICE) mrp_inr?:
    number | null;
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

export class CreateVariantDto extends VariantFields {
  @trim()
  @Matches(SKU, {
    message: 'SKU: letters, numbers, dot, dash or underscore, up to 40',
  })
  sku!: string;
}

export class UpdateVariantDto extends VariantFields {
  @Optional()
  @trim()
  @Matches(SKU, {
    message: 'SKU: letters, numbers, dot, dash or underscore, up to 40',
  })
  sku?: string;
}
