import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { fakeDb, type Row } from '../../payments/fake-db';
import { OrganiserDocumentsService } from './documents.service';

const pdf = Buffer.from('%PDF-1.7\n0123456789');
const file = { buffer: pdf, size: pdf.length };

function setup(
  missing: string[] = [],
  uploadError: string | null = null,
  kycStatus = 'not_started',
) {
  const row = (id: string, org: string, status = 'submitted') => ({
    id,
    organizer_id: org,
    doc_type: 'pan',
    status,
    storage_path: `${org}/${id}.pdf`,
  });
  const db = fakeDb(
    {
      organizer_kyc_documents: [
        row('d1', 'org1'),
        row('d2', 'org2'),
        row('d3', 'org1', 'accepted'),
      ],
      organizer_private: [
        { organizer_id: 'org1', kyc_status: kycStatus },
      ] as Row[],
      organizer_audit_log: [] as Row[],
    },
    { missing },
  );
  const bucket = {
    upload: jest.fn().mockResolvedValue({
      error: uploadError ? { message: uploadError } : null,
    }),
    remove: jest.fn().mockResolvedValue({ error: null }),
    createSignedUrl: jest.fn((p: string) =>
      Promise.resolve({ data: { signedUrl: `https://s/${p}` }, error: null }),
    ),
  };
  const from = db.client.from;
  // fakeDb has no order() or single().
  (db.client as Record<string, unknown>).from = (table: string) => {
    const q = from(table) as unknown as Record<string, unknown>;
    q.order ??= () => q;
    q.single ??= () => ({
      then: (done: (v: unknown) => unknown) =>
        (q as unknown as Promise<{ data: Row[]; error: unknown }>).then((v) =>
          done({ data: v.data?.[0] ?? null, error: v.error }),
        ),
    });
    return q;
  };
  (db.client as Record<string, unknown>).storage = { from: () => bucket };
  return {
    service: new OrganiserDocumentsService(db as never),
    bucket,
    tables: db.tables,
  };
}

describe('organiser verification documents', () => {
  it('OrganiserDocumentsController.list returns only this organiser, without paths', async () => {
    const s = setup();
    const out = await s.service.list('org1');
    expect(out.available).toBe(true);
    expect(out.data).toHaveLength(2);
  });

  it('OrganiserDocumentsController.upload stores under the folder of :organizerId', async () => {
    const s = setup();
    await s.service.upload('org1', 'u1', 'id_proof', file);
    const path = (s.bucket.upload.mock.calls[0] as unknown[])[0] as string;
    expect(path).toMatch(/^org1\/[a-f0-9-]{36}\.pdf$/);
    expect(s.tables.organizer_kyc_documents).toHaveLength(4);
  });

  it('refuses other files, other kinds and large files before storing', async () => {
    const s = setup();
    const bad = Buffer.from('<svg onload=alert(1)></svg>');
    await expect(
      s.service.upload('org1', 'u1', 'pan', { buffer: bad, size: 1 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      s.service.upload('org1', 'u1', '../x', file),
    ).rejects.toBeInstanceOf(BadRequestException);
    const big = Buffer.concat([pdf, Buffer.alloc(6 * 1024 * 1024)]);
    await expect(
      s.service.upload('org1', 'u1', 'pan', { buffer: big, size: 1 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(s.bucket.upload).not.toHaveBeenCalled();
  });

  it('says upload is off without the table or the bucket', async () => {
    const noTable = setup(['organizer_kyc_documents']);
    await expect(
      noTable.service.upload('org1', 'u1', 'pan', file),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(noTable.bucket.upload).not.toHaveBeenCalled();
    expect((await noTable.service.list('org1')).available).toBe(false);
    const noBucket = setup([], 'Bucket not found');
    await expect(
      noBucket.service.upload('org1', 'u1', 'pan', file),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('OrganiserDocumentsController.link refuses another organiser', async () => {
    const s = setup();
    await expect(s.service.link('org1', 'u1', 'd2')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(s.bucket.createSignedUrl).not.toHaveBeenCalled();
    expect((await s.service.link('org1', 'u1', 'd1')).url).toBe(
      'https://s/org1/d1.pdf',
    );
  });

  it('OrganiserDocumentsController.remove refuses another organiser', async () => {
    const s = setup();
    await expect(s.service.remove('org1', 'u1', 'd2')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(s.bucket.remove).not.toHaveBeenCalled();
    await s.service.remove('org1', 'u1', 'd1');
    expect(s.tables.organizer_kyc_documents.map((r) => r.id)).toEqual([
      'd2',
      'd3',
    ]);
  });

  it('keeps what was accepted or is under review', async () => {
    const s = setup();
    await expect(s.service.remove('org1', 'u1', 'd3')).rejects.toBeInstanceOf(
      ConflictException,
    );
    const review = setup([], null, 'submitted');
    await expect(
      review.service.remove('org1', 'u1', 'd1'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(review.bucket.remove).not.toHaveBeenCalled();
  });
});
