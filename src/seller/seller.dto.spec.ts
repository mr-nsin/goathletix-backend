import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  ApplyDto,
  CreateProductDto,
  CreateVariantDto,
  UpdateProductDto,
  UpdateProfileDto,
} from './dto/seller.dto';
import { StockDto } from './dto/stock.dto';

// The same options the app's global ValidationPipe uses.
const run = async <T extends object>(cls: new () => T, body: object) => {
  const o = plainToInstance(cls, body);
  const errors = await validate(o as object, { whitelist: true });
  const keys = Object.keys(o).filter(
    (k) => (o as Record<string, unknown>)[k] !== undefined,
  );
  return { o, keys, fields: errors.map((e) => e.property) };
};

const good = {
  title: 'Trail shoe',
  category: 'shoes',
  price_inr: 4999,
  external_url: 'https://shop.example/p',
  image_urls: ['https://cdn.example/a.jpg'],
};

describe('product DTOs', () => {
  it('accepts a good product', async () => {
    expect((await run(CreateProductDto, good)).fields).toEqual([]);
  });
  it('rejects http and non-url images, and more than 8', async () => {
    expect(
      (
        await run(CreateProductDto, {
          ...good,
          image_urls: ['http://x.example/a.jpg'],
        })
      ).fields,
    ).toContain('image_urls');
    expect(
      (
        await run(CreateProductDto, {
          ...good,
          image_urls: ['javascript:alert(1)'],
        })
      ).fields,
    ).toContain('image_urls');
    expect(
      (
        await run(CreateProductDto, {
          ...good,
          image_urls: Array(9).fill('https://x.example/a.jpg'),
        })
      ).fields,
    ).toContain('image_urls');
  });
  it('rejects bad prices, floats and an unknown category', async () => {
    for (const price_inr of [-1, 10_000_001, 12.5, 'free'])
      expect(
        (await run(CreateProductDto, { ...good, price_inr })).fields,
      ).toContain('price_inr');
    expect(
      (await run(CreateProductDto, { ...good, category: 'guns' })).fields,
    ).toContain('category');
  });
  it('caps text lengths', async () => {
    expect(
      (await run(CreateProductDto, { ...good, title: 'ab' })).fields,
    ).toContain('title');
    expect(
      (await run(CreateProductDto, { ...good, description: 'x'.repeat(5001) }))
        .fields,
    ).toContain('description');
  });
  it('strips status and ownership fields', async () => {
    const { keys } = await run(CreateProductDto, {
      ...good,
      review_status: 'approved',
      seller_id: 'x',
      is_active: false,
      slug: 'x',
    });
    for (const k of ['review_status', 'seller_id', 'is_active', 'slug'])
      expect(keys).not.toContain(k);
    const u = await run(UpdateProductDto, {
      review_status: 'approved',
      review_notes: 'x',
      title: 'Fine name',
    });
    expect(u.keys).toEqual(['title']);
  });
});

describe('variant and stock DTOs', () => {
  it('validates SKU and stock', async () => {
    expect(
      (await run(CreateVariantDto, { sku: 'A-1', stock_qty: 5 })).fields,
    ).toEqual([]);
    expect((await run(CreateVariantDto, { sku: 'bad sku!' })).fields).toContain(
      'sku',
    );
    expect(
      (await run(CreateVariantDto, { sku: 'A-1', stock_qty: -1 })).fields,
    ).toContain('stock_qty');
    expect(
      (await run(CreateVariantDto, { sku: 'A-1', stock_qty: 2_000_000 }))
        .fields,
    ).toContain('stock_qty');
  });
  it('lets staff change stock only', async () => {
    const { keys } = await run(StockDto, {
      stock_qty: 4,
      price_inr: 1,
      sku: 'x',
    });
    expect(keys).toEqual(['stock_qty']);
  });
});

describe('profile and application DTOs', () => {
  it('takes https banner and logo only; null clears', async () => {
    expect(
      (
        await run(UpdateProfileDto, {
          banner_url: 'https://x.example/b.png',
          logo_url: null,
        })
      ).fields,
    ).toEqual([]);
    expect(
      (await run(UpdateProfileDto, { banner_url: 'http://x.example/b.png' }))
        .fields,
    ).toContain('banner_url');
    expect(
      (await run(UpdateProfileDto, { website_url: 'ftp://x.example' })).fields,
    ).toContain('website_url');
  });
  it('cannot set status, verification, commission or slug', async () => {
    const { keys } = await run(UpdateProfileDto, {
      name: 'Shop',
      status: 'active',
      is_verified: true,
      commission_pct: 0,
      slug: 'x',
      owner_id: 'y',
    });
    expect(keys).toEqual(['name']);
  });
  it('caps policy text', async () => {
    expect(
      (await run(UpdateProfileDto, { return_policy: 'x'.repeat(3001) })).fields,
    ).toContain('return_policy');
  });
  it('needs a store name to apply', async () => {
    expect((await run(ApplyDto, { name: 'A' })).fields).toContain('name');
    expect(
      (await run(ApplyDto, { name: 'Run Gear Co', contact_email: 'a@b.co' }))
        .fields,
    ).toEqual([]);
  });
});
