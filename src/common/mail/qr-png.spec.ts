import { inflateSync } from 'zlib';
import { withPasses } from './mail.service';
import { qrPng } from './qr-png';

describe('entry pass picture', () => {
  it('is a well formed square PNG', () => {
    const png = qrPng('GA1.0123abcd', 2);
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    const width = png.readUInt32BE(16);
    expect(png.readUInt32BE(20)).toBe(width);
    const length = png.readUInt32BE(33);
    expect(inflateSync(png.subarray(41, 41 + length))).toHaveLength(
      (width + 1) * width,
    );
  });

  it('attaches one picture per pass and escapes the text', () => {
    const out = withPasses('<b> https://x.test/t/1', [
      { payload: 'GA1.a', caption: 'A & B' },
    ]);
    expect(out.html).toContain('&lt;b&gt;');
    expect(out.html).toContain('<a href="https://x.test/t/1">');
    expect(out.html).toContain('A &amp; B');
    expect(out.html).toContain('cid:pass0@goathletix');
    expect(out.attachments).toHaveLength(1);
  });
});
