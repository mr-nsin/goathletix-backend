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
  return { service: new UploadsService(db as never), upload };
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
});
