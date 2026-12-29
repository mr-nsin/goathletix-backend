import {
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { MailService } from '../common/mail/mail.service';
import { sellerAgreement } from './seller-agreement';
import { SellerMailService } from './seller-mail.service';
import { SellerService } from './seller.service';
import { fakeSupabase, isWrite, written } from './seller.testkit';
import { StaffSellersService } from './staff-sellers.service';

const SELLER = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

const mailer = (configured: boolean, send = jest.fn()) => {
  send.mockResolvedValue({ status: 'sent' });
  return {
    send,
    mail: { configured: () => configured, send } as unknown as MailService,
  };
};
const store = () =>
  fakeSupabase(() => ({
    name: 'Shop',
    owner_id: USER,
    contact_email: 'shop@example.test',
  }));

describe('seller mail', () => {
  it('reads nothing and sends nothing until mail is configured', async () => {
    const w = store();
    const m = mailer(false);
    const service = new SellerMailService(w.supabase, m.mail);
    await service.kycResult(SELLER, 'verified');
    await expect(
      service.teamInvite(SELLER, 'a@b.test', 'staff', '/x'),
    ).resolves.toBe(false);
    expect(w.queries).toHaveLength(0);
    expect(m.send).not.toHaveBeenCalled();
  });

  it('falls back to the contact address and never throws', async () => {
    const w = store();
    const m = mailer(true);
    await new SellerMailService(w.supabase, m.mail).storeStatus(
      SELLER,
      'suspended',
      'Why',
    );
    expect(m.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'shop@example.test',
        subject: 'Your store is suspended',
      }),
    );
    m.send.mockRejectedValue(new Error('down'));
    await expect(
      new SellerMailService(w.supabase, m.mail).newQuestion(SELLER, 'P', 'Q?'),
    ).resolves.toBeUndefined();
  });

  it('tells the store what staff decided on a product', async () => {
    const w = fakeSupabase(() => ({
      id: USER,
      seller_id: SELLER,
      title: 'Shoe',
    }));
    const productReview = jest.fn();
    await new StaffSellersService(w.supabase, {
      productReview,
    } as unknown as SellerMailService).reviewProduct(USER, USER, {
      decision: 'approved',
    });
    expect(productReview).toHaveBeenCalledWith(
      SELLER,
      { id: USER, title: 'Shoe' },
      'approved',
      undefined,
    );
  });
});

describe('seller agreement', () => {
  const kyc = {
    legal_name: 'Shop LLP',
    business_type: 'llp',
    address_line: '1 Road',
    city: 'Pune',
    state: 'MH',
    pincode: '411001',
    pan: 'ABCDE1234F',
    account_holder: 'Shop',
    bank_name: 'Bank',
    ifsc: 'HDFC0001234',
    account_number: '123456789012',
  };
  const configure = () => {
    process.env.SELLER_AGREEMENT_VERSION = '1';
    process.env.SELLER_AGREEMENT_URL = 'https://example.test/terms';
  };
  const db = (acceptances: unknown = null) =>
    fakeSupabase((q) =>
      q.table === 'seller_agreement_acceptances' ? acceptances : null,
    );

  it('is a draft until a version and an https link are set', () => {
    expect(sellerAgreement({}).required).toBe(false);
    expect(
      sellerAgreement({
        SELLER_AGREEMENT_VERSION: '1',
        SELLER_AGREEMENT_URL: 'http://x.test',
      }).required,
    ).toBe(false);
  });

  it('does not block KYC or record anything while a draft', async () => {
    delete process.env.SELLER_AGREEMENT_VERSION;
    const w = db();
    await new SellerService(w.supabase).submitKyc(SELLER, USER, kyc);
    expect(
      w.queries.filter((q) => q.table === 'seller_agreement_acceptances'),
    ).toHaveLength(0);
  });

  it('refuses KYC without the tick, before writing anything', async () => {
    configure();
    const w = db();
    await expect(
      new SellerService(w.supabase).submitKyc(SELLER, USER, kyc),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(w.queries.filter(isWrite)).toHaveLength(0);
  });

  it('records who accepted which version', async () => {
    configure();
    const w = db();
    await new SellerService(w.supabase).submitKyc(SELLER, USER, {
      ...kyc,
      agreement_version: '1',
    });
    const row = w.queries.find(
      (q) => q.table === 'seller_agreement_acceptances' && isWrite(q),
    )!;
    expect(row.ops.find(([n]) => n === 'upsert')![1][0]).toEqual({
      seller_id: SELLER,
      version: '1',
      accepted_by: USER,
    });
    expect(written(row)).toBeUndefined();
  });

  it('fails closed when the table is not there', async () => {
    configure();
    const w = fakeSupabase((q) =>
      q.table === 'seller_agreement_acceptances'
        ? { data: null, error: { code: 'PGRST205' } }
        : null,
    );
    await expect(
      new SellerService(w.supabase).submitKyc(SELLER, USER, kyc),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
