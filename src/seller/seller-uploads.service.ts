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

/** Store and product images, in the same public bucket the organiser uploads use. */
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
    const bucket = this.supabase.client.storage.from(PUBLIC_BUCKET);
    const { error } = await bucket.upload(path, file.buffer, {
      contentType: type.mime,
      upsert: false,
    });
    if (error) {
      if (/bucket not found|not_found|does not exist/i.test(error.message))
        throw new ServiceUnavailableException(
          'Image upload is not switched on yet',
        );
      this.logger.error(`upload -> ${error.message}`);
      throw new InternalServerErrorException('Could not upload the image');
    }
    return { url: bucket.getPublicUrl(path).data.publicUrl };
  }
}
