import { NotFoundException } from '@nestjs/common';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA } from '@nestjs/common/constants';
import type { SupabaseService } from '../../supabase.service';
import { PublicUnsubscribeController } from './communications.controller';
import { CommunicationsService } from './communications.service';

const ORG = '33333333-3333-4333-8333-333333333333';

function service() {
  const insert = jest.fn(() => Promise.resolve({ error: null }));
  const from = jest.fn(() => ({ insert }));
  const supabase = { client: { from } } as unknown as SupabaseService;
  return { svc: new CommunicationsService(supabase), insert, from };
}

describe('unsubscribe is POST only for changes', () => {
  const saved = process.env.UNSUBSCRIBE_SECRET;
  beforeEach(() => (process.env.UNSUBSCRIBE_SECRET = 'test-secret'));
  afterEach(() => {
    if (saved === undefined) delete process.env.UNSUBSCRIBE_SECRET;
    else process.env.UNSUBSCRIBE_SECRET = saved;
  });

  it('GET previews a valid link and writes nothing', () => {
    const { svc, from } = service();
    const token = svc.unsubscribeToken(ORG, 'email', 'a@b.co');
    const controller = new PublicUnsubscribeController(svc);
    expect(controller.preview(token)).toEqual({
      valid: true,
      unsubscribed: false,
      channel: 'email',
    });
    expect(from).not.toHaveBeenCalled();
  });

  it('GET of a forged link is 404 and writes nothing', () => {
    const { svc, from } = service();
    expect(() => svc.previewUnsubscribe('abc.def')).toThrow(NotFoundException);
    expect(from).not.toHaveBeenCalled();
  });

  it('POST writes the opt-out', async () => {
    const { svc, insert } = service();
    const token = svc.unsubscribeToken(ORG, 'email', 'a@b.co');
    const out = await new PublicUnsubscribeController(svc).unsubscribe(token);
    expect(out).toEqual({ unsubscribed: true, channel: 'email' });
    expect(insert).toHaveBeenCalledTimes(1);
  });

  it('routes the GET handler to preview and the POST handler to the change', () => {
    const handlerOf = (name: string): object =>
      Object.getOwnPropertyDescriptor(
        PublicUnsubscribeController.prototype,
        name,
      )?.value as object;
    expect(Reflect.getMetadata(METHOD_METADATA, handlerOf('preview'))).toBe(
      RequestMethod.GET,
    );
    expect(Reflect.getMetadata(METHOD_METADATA, handlerOf('unsubscribe'))).toBe(
      RequestMethod.POST,
    );
  });
});
