import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';

/** https only, no spaces. */
export const PHOTO_URL = /^https:\/\/[^\s"'<>\\]+$/i;

export class GalleryLinkDto {
  @IsString()
  @MaxLength(500)
  @Matches(PHOTO_URL, { message: 'Every link must start with https://' })
  url!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  label?: string;
}

export class GalleriesDto {
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => GalleryLinkDto)
  galleries!: GalleryLinkDto[];
}

export class BibLinkDto {
  @IsString()
  @Matches(/^[A-Za-z0-9-]{1,20}$/, {
    message: 'A BIB is up to 20 letters, digits or dashes',
  })
  bib!: string;

  @IsString()
  @MaxLength(500)
  @Matches(PHOTO_URL, { message: 'Every link must start with https://' })
  url!: string;
}

/** The body limit is 100 KB, so the screen sends a long list in parts of this size. */
export const BIB_BATCH = 200;

export class BibLinksDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(BIB_BATCH)
  @ValidateNested({ each: true })
  @Type(() => BibLinkDto)
  links!: BibLinkDto[];
}
