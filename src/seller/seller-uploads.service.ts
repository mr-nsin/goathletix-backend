import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { SupabaseService } from '../supabase.service';
import { MAX_IMAGE_BYTES, sniffImage } from '../uploads/image';
import { PUBLIC_BUCKET, type UploadedImage } from '../uploads/uploads.service';

export const SELLER_UPLOAD_KINDS = ['product-photo', 'logo', 'banner'] as const;

export const VIDEO_BUCKET = 'store-media';
export const MAX_VIDEO_BYTES = 25 * 1024 * 1024;

/** MP4 and WebM by their first bytes; the declared type is not trusted. */
export function sniffVideo(b: Buffer): { ext: string; mime: string } | null {
  if (b.length > 12 && b.toString('ascii', 4, 8) === 'ftyp')
    return { ext: 'mp4', mime: 'video/mp4' };
  if (b.length > 4 && b.readUInt32BE(0) === 0x1a45dfa3)
    return { ext: 'webm', mime: 'video/webm' };
  return null;
}

/** Store and product images, in the same public bucket the organiser uploads use; videos in their own. */
@Injectable()
export class SellerUploadsService {
  private readonly logger = new Logger(SellerUploadsService.name);

  constructor(private readonly supabase: SupabaseService) {}

  /** The path starts with the store id the guard already checked. The client's file name is never used. */
  async image(
    sellerId: string,
    kind: string,
    file: UploadedImage | undefined,
  ): Promise<{ url: string }> {
    if (!(SELLER_UPLOAD_KINDS as readonly string[]).includes(kind))
      throw new BadRequestException('Unknown image kind');
    if (!file?.buffer?.length)
      throw new BadRequestException('Choose an image to upload');
    if (file.buffer.length > MAX_IMAGE_BYTES)
      throw new BadRequestException('The image must be 5 MB or smaller');
    const type = sniffImage(file.buffer);
    if (!type) throw new BadRequestException('Upload a JPG, PNG or WebP image');

    const path = `sellers/${sellerId}/${kind}/${randomUUID()}.${type.ext}`;
    return this.store(PUBLIC_BUCKET, path, file.buffer, type.mime, 'Image');
  }

  async video(
    sellerId: string,
    file: UploadedImage | undefined,
  ): Promise<{ url: string }> {
    if (!file?.buffer?.length)
      throw new BadRequestException('Choose a video to upload');
    if (file.buffer.length > MAX_VIDEO_BYTES)
      throw new BadRequestException('The video must be 25 MB or smaller');
    const type = sniffVideo(file.buffer);
    if (!type) throw new BadRequestException('Upload an MP4 or WebM video');
    const path = `sellers/${sellerId}/video/${randomUUID()}.${type.ext}`;
    return this.store(VIDEO_BUCKET, path, file.buffer, type.mime, 'Video');
  }

  private async store(
    bucketName: string,
    path: string,
    buffer: Buffer,
    mime: string,
    what: 'Image' | 'Video',
  ): Promise<{ url: string }> {
    const bucket = this.supabase.client.storage.from(bucketName);
    const { error } = await bucket.upload(path, buffer, {
      contentType: mime,
      upsert: false,
    });
    if (error) {
      if (/bucket not found|not_found|does not exist/i.test(error.message))
        throw new ServiceUnavailableException(
          `${what} upload is not switched on yet`,
        );
      this.logger.error(`upload -> ${error.message}`);
      throw new InternalServerErrorException(
        `Could not upload the ${what.toLowerCase()}`,
      );
    }
    return { url: bucket.getPublicUrl(path).data.publicUrl };
  }
}
