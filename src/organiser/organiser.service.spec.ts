import {
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
} from '@nestjs/common';
import { OrganiserService } from './organiser.service';
import type { SupabaseService } from '../supabase.service';

const upsert = jest.fn().mockResolvedValue({ error: null });

function build(client: Record<string, unknown>) {
  const withProfiles = { from: () => ({ upsert }), ...client };
  return new OrganiserService({
    client: withProfiles,
  } as unknown as SupabaseService);
}

const dto = { name: 'Pune Runners', business_type: 'individual' as const };

describe('OrganiserService.apply', () => {
  it('calls the database function with the user id and returns the new organiser id', async () => {
    const rpc = jest.fn().mockResolvedValue({ data: 'org-1', error: null });
    const service = build({ rpc });
    await expect(
      service.apply('u1', { ...dto, pan: 'abcde1234f', city: 'Pune' }),
    ).resolves.toEqual({ organizer_id: 'org-1' });
    expect(rpc).toHaveBeenCalledWith(
      'create_organizer_application',
      expect.objectContaining({
        p_user: 'u1',
        p_name: 'Pune Runners',
        p_business_type: 'individual',
        p_pan: 'abcde1234f',
        p_city: 'Pune',
      }),
    );
  });

  it('creates the profile row the membership points at before applying', async () => {
    upsert.mockClear();
    const rpc = jest.fn().mockResolvedValue({ data: 'org-1', error: null });
    await build({ rpc }).apply('u1', dto);
    expect(upsert).toHaveBeenCalledWith(
      { id: 'u1' },
      { onConflict: 'id', ignoreDuplicates: true },
    );
    expect(upsert.mock.invocationCallOrder[0]).toBeLessThan(
      rpc.mock.invocationCallOrder[0],
    );
  });

  it('sends null for fields the organiser left out', async () => {
    const rpc = jest.fn().mockResolvedValue({ data: 'org-1', error: null });
    await build({ rpc }).apply('u1', dto);
    expect(rpc).toHaveBeenCalledWith(
      'create_organizer_application',
      expect.objectContaining({ p_pan: null, p_gstin: null, p_city: null }),
    );
  });

  it('maps "already owns an organiser" to 409', async () => {
    const rpc = jest.fn().mockResolvedValue({
      data: null,
      error: { code: '23505', message: 'x' },
    });
    await expect(build({ rpc }).apply('u1', dto)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('maps bad input from the database to 400', async () => {
    const rpc = jest.fn().mockResolvedValue({
      data: null,
      error: { code: '23514', message: 'x' },
    });
    await expect(build({ rpc }).apply('u1', dto)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('hides unexpected database errors behind a 500', async () => {
    const rpc = jest.fn().mockResolvedValue({
      data: null,
      error: { code: 'XX000', message: 'secret' },
    });
    const err = await build({ rpc })
      .apply('u1', dto)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(InternalServerErrorException);
    expect((err as Error).message).not.toContain('secret');
  });
});

describe('OrganiserService.memberships', () => {
  it('returns active memberships with organiser and check state', async () => {
    const rows = [
      {
        role: 'owner',
        status: 'active',
        organizer: {
          id: 'org-1',
          name: 'Pune Runners',
          organizer_private: {
            kyc_status: 'submitted',
            lite_verified_at: null,
          },
        },
      },
    ];
    const eqStatus = jest.fn().mockResolvedValue({ data: rows, error: null });
    const eqUser = jest.fn().mockReturnValue({ eq: eqStatus });
    const select = jest.fn().mockReturnValue({ eq: eqUser });
    const from = jest.fn().mockReturnValue({ select });
    const result = await build({ from }).memberships('u1');
    expect(from).toHaveBeenCalledWith('organizer_members');
    expect(eqUser).toHaveBeenCalledWith('user_id', 'u1');
    expect(eqStatus).toHaveBeenCalledWith('status', 'active');
    expect(result).toEqual([
      {
        role: 'owner',
        organizer: { id: 'org-1', name: 'Pune Runners' },
        kyc_status: 'submitted',
        can_publish_paid: false,
        can_receive_payouts: false,
      },
    ]);
  });

  it('allows paid publishing once the lite check passes, payouts only after full KYC', async () => {
    const rows = [
      {
        role: 'owner',
        status: 'active',
        organizer: {
          id: 'o',
          name: 'N',
          organizer_private: {
            kyc_status: 'verified',
            lite_verified_at: '2026-12-03T00:00:00Z',
          },
        },
      },
      {
        role: 'admin',
        status: 'active',
        organizer: {
          id: 'p',
          name: 'M',
          organizer_private: {
            kyc_status: 'submitted',
            lite_verified_at: '2026-12-03T00:00:00Z',
          },
        },
      },
    ];
    const eqStatus = jest.fn().mockResolvedValue({ data: rows, error: null });
    const select = jest
      .fn()
      .mockReturnValue({ eq: jest.fn().mockReturnValue({ eq: eqStatus }) });
    const result = await build({
      from: jest.fn().mockReturnValue({ select }),
    }).memberships('u1');
    expect(
      result.map((r) => [r.can_publish_paid, r.can_receive_payouts]),
    ).toEqual([
      [true, true],
      [true, false],
    ]);
  });

  it('throws InternalServerError on a database error', async () => {
    const eqStatus = jest
      .fn()
      .mockResolvedValue({ data: null, error: { message: 'boom' } });
    const select = jest
      .fn()
      .mockReturnValue({ eq: jest.fn().mockReturnValue({ eq: eqStatus }) });
    await expect(
      build({ from: jest.fn().mockReturnValue({ select }) }).memberships('u1'),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
  });
});
