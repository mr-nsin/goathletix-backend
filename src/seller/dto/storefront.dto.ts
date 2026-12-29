import { Allow } from 'class-validator';

/** `sections` is checked block by block in storefront.logic.ts; null restores the default page. */
export class SaveStorefrontDto {
  @Allow()
  sections: unknown;
}
