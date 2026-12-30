import { Allow } from 'class-validator';

/**
 * `sections` and `design` are checked field by field in storefront.logic.ts. `draft` true keeps the change off the
 * public page. `sections` null removes the draft (with `draft`), or restores the default page.
 */
export class SaveStorefrontDto {
  @Allow()
  sections: unknown;

  @Allow()
  design?: unknown;

  @Allow()
  draft?: unknown;
}
