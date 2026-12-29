import { parseProductQuery } from './catalog.controller.js';
import { likePattern } from './catalog.service.js';

describe('parseProductQuery', () => {
  it('applies defaults and trims the search text', () => {
    expect(parseProductQuery({})).toEqual({
      q: undefined,
      category: undefined,
      sort: 'newest',
      page: 1,
      currency: 'JOD',
    });
    expect(
      parseProductQuery({
        q: '  coffee ',
        category: 'hot-drinks',
        sort: 'price_desc',
        page: '3',
      }),
    ).toEqual({
      q: 'coffee',
      category: 'hot-drinks',
      sort: 'price_desc',
      page: 3,
      currency: 'JOD',
    });
    expect(parseProductQuery({ q: '   ' }).q).toBeUndefined();
  });

  it.each([
    [{ sort: 'cheap' }],
    [{ currency: 'EUR' }],
    [{ page: '0' }],
    [{ page: '1001' }],
    [{ page: '1.5' }],
    [{ page: '-1' }],
    [{ category: 'Bad Slug' }],
    [{ category: 'a'.repeat(121) }],
    [{ q: 'x'.repeat(65) }],
    [{ q: ['a', 'b'] }],
    [{ extra: '1' }],
  ])('refuses %j', (raw) => {
    expect(() => parseProductQuery(raw)).toThrow('Bad Request');
  });
});

describe('likePattern', () => {
  it('escapes LIKE wildcards and the escape character', () => {
    expect(likePattern('50%_off\\')).toBe('%50\\%\\_off\\\\%');
  });
});
