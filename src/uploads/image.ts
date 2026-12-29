/** What an upload really is, read from its first bytes. The browser's file name and type are never trusted. */

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export interface ImageType {
  ext: 'jpg' | 'png' | 'webp';
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
}

export interface DocumentType {
  ext: ImageType['ext'] | 'pdf';
  mime: ImageType['mime'] | 'application/pdf';
}

/** An ID document: a photo of it, or a PDF. */
export function sniffDocument(buf: Buffer): DocumentType | null {
  if (buf.length >= 12 && buf.toString('ascii', 0, 5) === '%PDF-')
    return { ext: 'pdf', mime: 'application/pdf' };
  return sniffImage(buf);
}

export function sniffImage(buf: Buffer): ImageType | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)
    return { ext: 'jpg', mime: 'image/jpeg' };
  if (buf.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')))
    return { ext: 'png', mime: 'image/png' };
  if (
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  )
    return { ext: 'webp', mime: 'image/webp' };
  return null;
}
