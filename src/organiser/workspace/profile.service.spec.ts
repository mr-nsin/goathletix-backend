import { ConflictException, BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { SupabaseService } from '../../supabase.service';
import { OrganiserProfileDto } from './dto/profile.dto';
import { ProfileService } from './profile.service';

const ORG = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const STORED = {
  name: 'Old Club',
  contact_email: null,
  contact_phone: null,
  website_url: null,
};

function build(updateError: { code: string; message: string } | null = null) {
  const updates: unknown[] = [];
  const audits: Array<Record<string, unknown>> = [];
  const filters: unknown[][] = [];
  const from = (table: string) => {
    let updating = false;
    const b: Record<string, unknown> = {
      select: () => b,
      eq: (...args: unknown[]) => {
        filters.push(args);
        return b;
      },
      update: (row: unknown) => {
        updating = true;
        updates.push(row);
        return b;
      },
      insert: (row: Record<string, unknown>) => {
        if (table === 'organizer_audit_log') audits.push(row);
        return Promise.resolve({ error: null });
      },
      maybeSingle: () => Promise.resolve({ data: STORED, error: null }),
      then: (done: (r: unknown) => unknown) =>
        Promise.resolve(
          updating
            ? { data: updateError ? null : [{ id: ORG }], error: updateError }
            : { data: null, error: null },
        ).then(done),
    };
    return b;
  };
  return {
    service: new ProfileService({
      client: { from },
    } as unknown as SupabaseService),
    updates,
    audits,
    filters,
  };
}

describe('organiser profile', () => {
  it('renames without touching slug or verification, and audits both names', async () => {
    const { service, updates, audits, filters } = build();
    await service.save(ORG, USER, { name: 'New Club' });
    expect(updates).toEqual([{ name: 'New Club' }]);
    expect(filters.every((f) => f[0] === 'id' && f[1] === ORG)).toBe(true);
    expect(audits[0].action).toBe('organizer.profile');
    expect(audits[0].changes).toEqual({
      fields: ['name'],
      name: { from: 'Old Club', to: 'New Club' },
    });
  });

  it('keeps contact values out of the audit row and clears an emptied field', async () => {
    const { service, updates, audits } = build();
    await service.save(ORG, USER, {
      contactEmail: 'a@club.org',
      websiteUrl: '',
    });
    expect(updates).toEqual([
      { contact_email: 'a@club.org', website_url: null },
    ]);
    expect(JSON.stringify(audits[0])).not.toContain('a@club.org');
  });

  it('refuses a taken name and a website that is not https', async () => {
    await expect(
      build({ code: '23505', message: 'dup' }).service.save(ORG, USER, {
        name: 'Taken',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      build().service.save(ORG, USER, { websiteUrl: 'https://nodot' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(build().service.save(ORG, USER, {})).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('validates the DTO', async () => {
    const errors = await validate(
      plainToInstance(OrganiserProfileDto, {
        name: ' ',
        contactEmail: 'no',
        contactPhone: 'abc',
        websiteUrl: 'http://a.com',
      }),
    );
    expect(errors.map((e) => e.property).sort()).toEqual([
      'contactEmail',
      'contactPhone',
      'name',
      'websiteUrl',
    ]);
    expect(
      await validate(
        plainToInstance(OrganiserProfileDto, {
          contactEmail: '',
          contactPhone: '+91 98765 43210',
          websiteUrl: 'https://a.com',
        }),
      ),
    ).toHaveLength(0);
  });
});
