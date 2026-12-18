export type SectionStatus = 'complete' | 'incomplete' | 'not_required';

export interface ReadinessInput {
  legalName: string | null;
  panOnFile: boolean;
  address: unknown;
  hasBank: boolean;
  gstin: string | null;
  declaredOrgType: string | null;
  businessType: string | null;
  registrationNumber: string | null;
  signatoryName: string | null;
  profileDone: boolean;
}

const COMPANY_TYPES = [
  'llp',
  'private_limited',
  'public_limited',
  'trust_society',
  'partnership',
];

/** Company, LLP, trust or society need registration details; an individual does not. */
export function needsCompanyDetails(input: ReadinessInput): boolean {
  return (
    input.declaredOrgType === 'company' ||
    input.declaredOrgType === 'trust' ||
    (input.businessType !== null && COMPANY_TYPES.includes(input.businessType))
  );
}

export function sectionStatuses(input: ReadinessInput) {
  const company: SectionStatus = !needsCompanyDetails(input)
    ? 'not_required'
    : input.registrationNumber && input.signatoryName
      ? 'complete'
      : 'incomplete';
  return {
    profile: (input.profileDone ? 'complete' : 'incomplete') as SectionStatus,
    pan: (input.panOnFile && input.legalName
      ? 'complete'
      : 'incomplete') as SectionStatus,
    address: (input.address ? 'complete' : 'incomplete') as SectionStatus,
    bank: (input.hasBank ? 'complete' : 'incomplete') as SectionStatus,
    company,
    // GST is optional: an organiser below the threshold has none.
    gst: (input.gstin ? 'complete' : 'not_required') as SectionStatus,
  };
}

/** Sections that must be complete before KYC can be submitted for paid events and payouts. */
export function missingForSubmit(input: ReadinessInput): string[] {
  const sections = sectionStatuses(input);
  return (['pan', 'address', 'bank', 'company'] as const).filter(
    (key) => sections[key] === 'incomplete',
  );
}

export function last4(value: string): string {
  return value.slice(-4);
}

/** A changed bank account is not used for payouts until this long after the change (F-12). */
export const BANK_COOLDOWN_HOURS = 24;

/** When payouts may start using the account, or null when it was never changed since the cooldown was introduced. */
export function payoutEligibleFrom(
  changedAt: string | null | undefined,
): string | null {
  if (!changedAt) return null;
  const at = new Date(changedAt).getTime();
  if (Number.isNaN(at)) return null;
  return new Date(at + BANK_COOLDOWN_HOURS * 3_600_000).toISOString();
}

export function inBankCooldown(
  changedAt: string | null | undefined,
  now: Date = new Date(),
): boolean {
  const from = payoutEligibleFrom(changedAt);
  return from !== null && new Date(from).getTime() > now.getTime();
}
