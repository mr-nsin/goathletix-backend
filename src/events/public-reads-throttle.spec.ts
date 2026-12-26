import { GUARDS_METADATA } from '@nestjs/common/constants';
import { PublicThrottleGuard } from '../common/throttle/public-throttle.guard';
import { TaxonomyController } from '../taxonomy/taxonomy.controller';
import { EventsController } from './events.controller';

describe('public catalogue reads', () => {
  it.each([EventsController, TaxonomyController])(
    '%p is rate limited',
    (controller) => {
      expect(Reflect.getMetadata(GUARDS_METADATA, controller)).toContain(
        PublicThrottleGuard,
      );
    },
  );
});
