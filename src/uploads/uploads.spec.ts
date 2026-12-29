import {
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { fakeDb } from '../payments/fake-db';
import { sniffImage } from './image';
import { UploadsService } from './uploads.service';

const png = Buffer.concat([
  Buffer.from('89504e470d0a1a0a', 'hex'),
  Buffer.alloc(16),
]);

function setup(uploadError: string | null = null) {
  const db = fakeDb({
    tickets: [
      {
        id: 't1',
        event_id: 'e1',
        participant_id: 'p1',
        events: { organizer_id: 'org1' },
      },
    ],
    participants: [{ id: 'p1', photo_path: 'e1/t1.png' }],
    events: [{ id: 'e1', publication_status: 'published' }],
  });
  const upload = jest.fn().mockResolvedValue({
    error: uploadError ? { message: uploadError } : null,
  });
  (db.client as Record<string, unknown>).storage = {
    from: () => ({
      upload,
      getPublicUrl: (p: string) => ({
        data: { publicUrl: `https://cdn/${p}` },
      }),
      createSignedUrl: (p: string) =>
        Promise.resolve({ data: { signedUrl: `https://s/${p}` }, error: null }),
    }),
  };
  return {
    service: new UploadsService(db as never),
    upload,
    tables: db.tables,
  };
}

describe('uploads', () => {
  it('reads the type from the bytes, not the name', () => {
    expect(sniffImage(png)?.mime).toBe('image/png');
    expect(sniffImage(Buffer.from('<svg onload=alert(1)></svg>'))).toBeNull();
  });

  it('refuses other files and large files', async () => {
    const s = setup();
    await expect(
      s.service.organiserImage('org1', 'logo', {
        buffer: Buffer.from('not an image at all'),
        size: 19,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      s.service.organiserImage('org1', 'logo', {
        buffer: Buffer.concat([png, Buffer.alloc(6 * 1024 * 1024)]),
        size: 1,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(s.upload).not.toHaveBeenCalled();
  });

  it('OrganiserUploadsController.upload stores only under the folder of :organizerId', async () => {
    const s = setup();
    const out = await s.service.organiserImage('org1', 'logo', {
      buffer: png,
      size: png.length,
    });
    expect(out.url).toMatch(/^https:\/\/cdn\/org1\/logo\/.+\.png$/);
  });

  it('says upload is off when the bucket is missing', async () => {
    const s = setup('Bucket not found');
    await expect(
      s.service.organiserImage('org1', 'logo', {
        buffer: png,
        size: png.length,
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('OrganiserUploadsController.photo refuses another organiser', async () => {
    const s = setup();
    await expect(
      s.service.participantPhotoForOrganiser('org2', 'e1', 't1'),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      s.service.participantPhotoForOrganiser('org1', 'e1', 't1'),
    ).resolves.toEqual({ url: 'https://s/e1/t1.png' });
  });

  it('OrganiserUploadsController.idProof refuses another organiser', async () => {
    const s = setup();
    await expect(
      s.service.idProofForOrganiser('org2', 'e1', 't1', 'u'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('takes an ID document only for a published event that asks, and only images or PDF', async () => {
    const s = setup();
    const pdf = { buffer: Buffer.from('%PDF-1.7 0123456789'), size: 19 };
    await expect(s.service.idProof('e9', pdf)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(s.service.idProof('e1', pdf)).rejects.toThrow('does not ask');
    s.tables.event_settings = [{ event_id: 'e1', require_id_proof: true }];
    await expect(
      s.service.idProof('e1', {
        buffer: Buffer.from('plain text here'),
        size: 1,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(s.service.idProof('e1', pdf)).resolves.toEqual({
      ref: expect.stringMatching(/^[a-f0-9-]{36}\.pdf$/) as string,
    });
  });
});
