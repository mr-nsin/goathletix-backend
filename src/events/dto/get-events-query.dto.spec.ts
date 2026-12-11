import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { GetEventsQueryDto } from './get-events-query.dto';

async function errorsFor(query: Record<string, unknown>) {
  const dto = plainToInstance(GetEventsQueryDto, query);
  const errors = await validate(dto, { whitelist: true });
  return errors.map((e) => e.property);
}

describe('GetEventsQueryDto bounds', () => {
  it('defaults page to 1 and limit to 10', () => {
    const dto = plainToInstance(GetEventsQueryDto, {});
    expect(dto.page).toBe(1);
    expect(dto.limit).toBe(10);
  });

  it('accepts limit 100 and rejects 101', async () => {
    expect(await errorsFor({ limit: '100' })).toEqual([]);
    expect(await errorsFor({ limit: '101' })).toEqual(['limit']);
  });

  it('accepts page 100000 and rejects 100001', async () => {
    expect(await errorsFor({ page: '100000' })).toEqual([]);
    expect(await errorsFor({ page: '100001' })).toEqual(['page']);
  });

  it('accepts a 100-character search and rejects 101', async () => {
    expect(await errorsFor({ search: 'a'.repeat(100) })).toEqual([]);
    expect(await errorsFor({ search: 'a'.repeat(101) })).toEqual(['search']);
  });
});
