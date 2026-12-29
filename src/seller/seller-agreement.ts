/**
 * Seller agreement acceptance (GA-078): the mechanism only. The legal text is the owner's: publish it, then set
 * SELLER_AGREEMENT_VERSION and SELLER_AGREEMENT_URL (https). Until both are set the agreement is a draft, nothing
 * is accepted and onboarding is not blocked. A new version must be accepted again at the next KYC submission.
 */
export interface SellerAgreement {
  required: boolean;
  version: string | null;
  url: string | null;
}

export function sellerAgreement(
  env: NodeJS.ProcessEnv = process.env,
): SellerAgreement {
  const version = env.SELLER_AGREEMENT_VERSION?.trim().slice(0, 40);
  const url = env.SELLER_AGREEMENT_URL?.trim();
  if (!version || !url?.startsWith('https://'))
    return { required: false, version: null, url: null };
  return { required: true, version, url };
}
