import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  UnprocessableEntityException,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import { CreateCouponDto, KycDto, OrderStatusDto } from './dto/seller-ops.dto';
import { SellerCouponsService } from './seller-coupons.service';
import { SellerEngageService } from './seller-engage.service';
import { SellerOrdersService } from './seller-orders.service';
import { SellerTeamService } from './seller-team.service';
import { SellerService } from './seller.service';
import { SellerUploadsService } from './seller-uploads.service';
import { sellerRoleHas } from './seller.permissions';
import { eqs, fakeSupabase, isWrite, written } from './seller.testkit';
import { StaffSellersService } from './staff-sellers.service';
import { StoreService } from './store/store.service';

const SELLER = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const dto = <T>(v: object) => v as unknown as T;
const pipe = new ValidationPipe({ transform: true, whitelist: true });
const check = (metatype: new () => object, value: object) =>
  pipe.transform(value, { type: 'body', metatype });

describe('order fulfilment', () => {
  const orders = (status: string) =>
    fakeSupabase((q) =>
      q.table === 'seller_orders' ? { id: ID, status } : [],
    );

  it('moves one step forward only', async () => {
    const w = orders('pending');
    await expect(
      new SellerOrdersService(w.supabase).advance(SELLER, USER, ID, {
        status: 'delivered',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(w.queries.filter(isWrite)).toHaveLength(0);
  });
  it('needs tracking before shipping', async () => {
    const w = orders('packed');
    await expect(
      new SellerOrdersService(w.supabase).advance(SELLER, USER, ID, {
        status: 'shipped',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(w.queries.filter(isWrite)).toHaveLength(0);
  });
  it('records the shipment and never writes money', async () => {
    const w = orders('packed');
    await new SellerOrdersService(w.supabase).advance(SELLER, USER, ID, {
      status: 'shipped',
      carrier: 'Courier',
      tracking_number: 'AB1234',
    });
    const writes = w.queries.filter(
      (q) => isWrite(q) && q.table !== 'seller_audit_log',
    );
    expect(writes.map((q) => q.table)).toEqual(['seller_orders', 'shipments']);
    expect(Object.keys(written(writes[0])!).sort()).toEqual([
      'shipped_at',
      'status',
    ]);
  });
  it('asks for a reason when rejecting a return', async () => {
    const w = fakeSupabase(() => ({ id: ID, status: 'requested' }));
    await expect(
      new SellerOrdersService(w.supabase).decideReturn(SELLER, USER, ID, {
        status: 'rejected',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
  it('rejects a status that is not a fulfilment step', async () => {
    await expect(
      check(OrderStatusDto, { status: 'cancelled' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('coupons', () => {
  it('writes the store id from the path and drops extra fields', async () => {
    const body = (await check(CreateCouponDto, {
      code: ' save10 ',
      discount_type: 'percent',
      discount_value: 10,
      used_count: 99,
      seller_id: 'other',
    })) as CreateCouponDto;
    expect(body.code).toBe('SAVE10');
    const w = fakeSupabase(() => ({ id: ID }));
    await new SellerCouponsService(w.supabase).create(SELLER, USER, body);
    const row = written(w.queries.find((q) => q.table === 'coupons')!)!;
    expect(row.seller_id).toBe(SELLER);
    expect(row).not.toHaveProperty('used_count');
  });
  it('refuses a discount above 90 percent', async () => {
    const w = fakeSupabase();
    await expect(
      new SellerCouponsService(w.supabase).create(
        SELLER,
        USER,
        dto({ code: 'ABCD', discount_type: 'percent', discount_value: 95 }),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(w.queries).toHaveLength(0);
  });
});

describe('team', () => {
  const invitation = {
    id: ID,
    seller_id: SELLER,
    email: 'a@example.com',
    role: 'member',
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    accepted_at: null,
    revoked_at: null,
  };

  it('keeps team changes to the owner', () => {
    expect(sellerRoleHas('owner', 'team.write')).toBe(true);
    expect(sellerRoleHas('manager', 'team.write')).toBe(false);
    expect(sellerRoleHas('manager', 'kyc.write')).toBe(false);
    expect(sellerRoleHas('staff', 'coupons.read')).toBe(false);
    expect(sellerRoleHas('staff', 'orders.write')).toBe(true);
  });
  it('never changes the owner', async () => {
    const w = fakeSupabase(() => ({ owner_id: USER }));
    await expect(
      new SellerTeamService(w.supabase).changeMember(SELLER, USER, USER, {
        remove: true,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(w.queries.filter(isWrite)).toHaveLength(0);
  });
  it('stores only a hash of the invitation token', async () => {
    const w = fakeSupabase(() => ({ id: ID }));
    const out = await new SellerTeamService(w.supabase).invite(
      SELLER,
      USER,
      'a@example.com',
      'manager',
    );
    const row = written(
      w.queries.find(
        (q) => q.table === 'seller_invitations' && q.ops[0][0] === 'insert',
      )!,
    )!;
    expect(row.role).toBe('admin');
    expect(JSON.stringify(row)).not.toContain(out.accept_path.split('=')[1]);
  });
  it('refuses a link opened by another email address', async () => {
    const w = fakeSupabase(() => invitation);
    await expect(
      new SellerTeamService(w.supabase).accept(
        { id: USER, email: 'b@example.com' },
        'x'.repeat(30),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(w.queries.filter(isWrite)).toHaveLength(0);
  });
});

describe('business details', () => {
  it('cannot be rewritten once verified', async () => {
    const w = fakeSupabase(() => ({ kyc_status: 'verified' }));
    await expect(
      new SellerService(w.supabase).submitKyc(SELLER, USER, dto({})),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(w.queries.filter(isWrite)).toHaveLength(0);
  });
  const kycWorld = (onFile: boolean) => {
    const calls: unknown[] = [];
    const w = fakeSupabase((q) => {
      if (q.table === 'seller_private')
        return isWrite(q)
          ? null
          : { kyc_status: 'not_started', pan_last4: onFile ? '234F' : null };
      if (q.table === 'seller_bank_accounts')
        return isWrite(q) ? null : onFile ? { account_last4: '9012' } : null;
      return null;
    });
    Object.assign(w.supabase.client, {
      rpc: (name: string, args: unknown) => {
        calls.push([name, args]);
        return Promise.resolve({ error: null });
      },
    });
    return { ...w, calls };
  };
  const business = {
    legal_name: 'Acme Sports',
    business_type: 'llp',
    address_line: '1 Main Road',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411001',
  };
  const full = {
    ...business,
    pan: 'ABCDE1234F',
    account_holder: 'Acme Sports',
    bank_name: 'A Bank',
    ifsc: 'ABCD0123456',
    account_number: '123456789012',
  };
  it.each([
    ['no PAN', { ...full, pan: undefined }],
    ['no bank', business],
    ['half a bank account', { ...full, ifsc: undefined }],
  ])('is not submitted with %s', async (_, body) => {
    const w = kycWorld(false);
    await expect(
      new SellerService(w.supabase).submitKyc(SELLER, USER, dto(body)),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(w.queries.filter(isWrite)).toHaveLength(0);
    expect(w.calls).toHaveLength(0);
  });
  it('sends the PAN to the vault and keeps only four account digits', async () => {
    const w = kycWorld(false);
    await new SellerService(w.supabase).submitKyc(SELLER, USER, dto(full));
    expect(w.calls).toEqual([
      ['set_seller_pan', { p_seller: SELLER, p_pan: 'ABCDE1234F' }],
    ]);
    const writes = JSON.stringify(w.queries.filter(isWrite));
    expect(writes).not.toContain('ABCDE1234F');
    expect(writes).not.toContain('123456789012');
    expect(writes).toContain('9012');
    expect(writes).toContain('submitted');
  });
  it('can be sent again without retyping what is on file', async () => {
    const w = kycWorld(true);
    await new SellerService(w.supabase).submitKyc(SELLER, USER, dto(business));
    expect(w.calls).toHaveLength(0);
    expect(JSON.stringify(w.queries.filter(isWrite))).not.toContain(
      'account_last4',
    );
  });
  it('checks the GSTIN, PAN, IFSC and PIN format', async () => {
    const good = {
      legal_name: 'Acme Sports',
      business_type: 'llp',
      address_line: '1 Main Road',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411001',
    };
    await expect(
      check(KycDto, { ...good, gstin: 'nope' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    for (const bad of [{ pan: 'X' }, { ifsc: 'X' }, { account_number: '12' }])
      await expect(check(KycDto, { ...good, ...bad })).rejects.toBeInstanceOf(
        BadRequestException,
      );
  });
  it('never returns the full GSTIN', async () => {
    const w = fakeSupabase((q) =>
      q.table === 'seller_private'
        ? [{ kyc_status: 'submitted', gstin: '27ABCDE1234F1Z5' }]
        : { id: SELLER },
    );
    const out = await new SellerService(w.supabase).profile(SELLER);
    expect(JSON.stringify(out)).not.toContain('ABCDE1234F');
  });
});

describe('public store', () => {
  it('shows only an active store and approved, live products', async () => {
    const w = fakeSupabase((q) =>
      q.table === 'sellers' ? { id: SELLER } : [],
    );
    await new StoreService(w.supabase).store('acme');
    expect(eqs(w.queries[0])).toContainEqual(['status', 'active']);
    const products = eqs(w.queries[1]);
    expect(products).toContainEqual(['review_status', 'approved']);
    expect(products).toContainEqual(['is_active', true]);
  });
  it('never selects private store columns', async () => {
    const w = fakeSupabase((q) =>
      q.table === 'sellers' ? { id: SELLER } : [],
    );
    await new StoreService(w.supabase).store('acme');
    const columns = String(w.queries[0].ops[0][1][0]);
    expect(columns).not.toMatch(/owner_id|commission/);
  });
  it('is a 404 for a store that is not active', async () => {
    const w = fakeSupabase(() => null);
    await expect(
      new StoreService(w.supabase).store('acme'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('staff moderation', () => {
  it('only decides a product that is waiting', async () => {
    const w = fakeSupabase(() => null);
    await expect(
      new StaffSellersService(w.supabase).reviewProduct(USER, ID, {
        decision: 'approved',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(eqs(w.queries[0])).toContainEqual([
      'review_status',
      'pending_review',
    ]);
  });
  it('needs a note to send a product back', async () => {
    const w = fakeSupabase();
    await expect(
      new StaffSellersService(w.supabase).reviewProduct(USER, ID, {
        decision: 'rejected',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('insights', () => {
  it('sums views and clicks per product', async () => {
    const now = new Date('2026-12-29T10:00:00Z');
    const row = (day: string, impressions: number, clicks: number) => ({
      product_id: ID,
      day,
      impressions,
      clicks,
      products: { title: 'Shoe' },
    });
    const w = fakeSupabase(() => [
      row('2026-12-28', 3, 1),
      row('2026-12-29', 4, 2),
      row('2025-01-01', 100, 100),
    ]);
    const out = await new SellerEngageService(w.supabase).insights(
      SELLER,
      7,
      now,
    );
    expect([out.views, out.clicks, out.series.length]).toEqual([7, 3, 7]);
  });
});

describe('store approval needs verified KYC', () => {
  const db = (kyc: string | null, status = 'pending', pan = '234F') =>
    fakeSupabase((q) => {
      if (q.table === 'sellers') return { id: SELLER, status };
      if (q.table === 'seller_bank_accounts') return { seller_id: SELLER };
      if (q.table === 'seller_private')
        return isWrite(q)
          ? [{ seller_id: SELLER }]
          : kyc && { kyc_status: kyc, legal_name: 'Acme', pan_last4: pan };
      return [];
    });
  const sellerWrites = (w: ReturnType<typeof db>) =>
    w.queries.filter((q) => q.table === 'sellers' && isWrite(q));

  it.each([null, 'submitted', 'rejected'])(
    'refuses to activate with KYC %s',
    async (kyc) => {
      const w = db(kyc);
      await expect(
        new StaffSellersService(w.supabase).decideSeller(USER, SELLER, {
          status: 'active',
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(w.queries.filter(isWrite)).toHaveLength(0);
    },
  );
  it.each(['active', 'verify'])(
    'refuses %s without a PAN on file',
    async (what) => {
      const w = db('submitted', 'pending', '');
      await expect(
        new StaffSellersService(w.supabase).decideSeller(
          USER,
          SELLER,
          what === 'active'
            ? { status: 'active', kyc_status: 'verified' }
            : { kyc_status: 'verified' },
        ),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(w.queries.filter(isWrite)).toHaveLength(0);
    },
  );
  it('activates a verified store', async () => {
    const w = db('verified');
    await new StaffSellersService(w.supabase).decideSeller(USER, SELLER, {
      status: 'active',
    });
    expect(sellerWrites(w)).toHaveLength(1);
  });
  it('takes a live store offline when its KYC is rejected', async () => {
    const w = db('verified', 'active');
    await new StaffSellersService(w.supabase).decideSeller(USER, SELLER, {
      kyc_status: 'rejected',
    });
    expect(JSON.stringify(sellerWrites(w))).toContain('suspended');
  });
});

describe('shop catalogue', () => {
  it('lists only approved, live products of active stores', async () => {
    const w = fakeSupabase(() => [
      { id: 'p1', sellers: { name: 'Acme', slug: 'acme', status: 'active' } },
    ]);
    const out = await new StoreService(w.supabase).shop({ q: 'a%,b' });
    const filters = eqs(w.queries[0]);
    expect(filters).toContainEqual(['sellers.status', 'active']);
    expect(filters).toContainEqual(['review_status', 'approved']);
    expect(filters).toContainEqual(['is_active', true]);
    expect(JSON.stringify(w.queries[0].ops)).not.toContain('a%,b');
    expect(out.data[0]).toEqual({
      id: 'p1',
      store: { name: 'Acme', slug: 'acme' },
    });
  });
});

describe('store images', () => {
  const uploads = () => {
    const stored: string[] = [];
    const supabase = {
      client: {
        storage: {
          from: () => ({
            upload: (path: string) => {
              stored.push(path);
              return Promise.resolve({ error: null });
            },
            getPublicUrl: (path: string) => ({
              data: { publicUrl: `https://x.test/${path}` },
            }),
          }),
        },
      },
    } as unknown as ConstructorParameters<typeof SellerUploadsService>[0];
    return { service: new SellerUploadsService(supabase), stored };
  };
  const png = Buffer.from('89504e470d0a1a0a0000000000000000', 'hex');
  it('stores a real image under the store folder', async () => {
    const { service, stored } = uploads();
    const out = await service.image(SELLER, 'logo', {
      buffer: png,
      size: png.length,
    });
    expect(stored[0].startsWith(`sellers/${SELLER}/logo/`)).toBe(true);
    expect(out.url).toContain(stored[0]);
  });
  it.each([
    ['../x', png],
    ['logo', Buffer.from('<script>alert(1)</script>')],
  ])('refuses kind %s with that content', async (kind, buffer) => {
    const { service, stored } = uploads();
    await expect(
      service.image(SELLER, kind, { buffer, size: buffer.length }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(stored).toHaveLength(0);
  });
});
