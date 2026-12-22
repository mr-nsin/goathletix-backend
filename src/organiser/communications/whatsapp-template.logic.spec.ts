import { BadRequestException } from '@nestjs/common';
import {
  assertPlaceholders,
  unknownPlaceholders,
} from './whatsapp-template.logic';

describe('whatsapp template placeholders', () => {
  it('accepts every allowed placeholder, with or without inner spaces', () => {
    const text =
      '{{participant_name}} {{ event_name }} {{event_date}} {{event_venue}} {{ticket_type}} {{bib}} {{order_id}}';
    expect(unknownPlaceholders(text)).toEqual([]);
  });

  it('lists unknown placeholders once each', () => {
    expect(unknownPlaceholders('{{foo}} {{bib}} {{foo}} {{1}}')).toEqual([
      'foo',
      '1',
    ]);
  });

  it('throws a 400 that names the field and the placeholder', () => {
    expect(() => assertPlaceholders({ body: 'Hi {{first_name}}' })).toThrow(
      BadRequestException,
    );
    expect(() => assertPlaceholders({ footer: '{{secret}}' })).toThrow(
      /footer uses \{\{secret\}\}/,
    );
  });

  it('ignores empty and missing fields', () => {
    expect(() =>
      assertPlaceholders({
        header: null,
        body: 'Plain text',
        footer: undefined,
      }),
    ).not.toThrow();
  });
});
