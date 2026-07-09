import { match, P } from 'ts-pattern';
import type { Equal, Expect } from '../src/types/helpers';

describe('salemkode reported ts-pattern issues', () => {
  it('#331 keeps anonymous P.select inference across multiple patterns', () => {
    const obj = { description: 'length' } as unknown;

    const message = match(obj)
      .with(
        { errors: P.select(P.string) },
        { description: P.select(P.string) },
        (message) => {
          type t = Expect<Equal<typeof message, string>>;
          return message.replace('length', 'characters');
        }
      )
      .otherwise(() => '');

    expect(message).toBe('characters');
  });

  it('#323 branded primitive literal patterns are not treated as exhaustive', () => {
    type BrandedId = string & { __type: 'id' };
    const id = '123' as BrandedId;

    function test(input: BrandedId) {
      return match(input)
        .with(id, () => 'matched')
        // @ts-expect-error matching one branded primitive value is not exhaustive
        .exhaustive();
    }

    expect(() => test('456' as BrandedId)).toThrow();
  });
});
