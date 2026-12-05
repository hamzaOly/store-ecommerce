import { csvCell, parsePeriod, parseRange } from './reports.input.js';

describe('report input', () => {
  it('accepts a window and defaults to months', () => {
    expect(parsePeriod({ from: '2026-12-01', to: '2026-12-31' })).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
      unit: 'month',
    });
    expect(
      parsePeriod({ from: '2026-12-01', to: '2026-12-01', unit: 'day' }).unit,
    ).toBe('day');
    expect(parseRange({ from: '2026-12-01', to: '2026-12-02' }).unit).toBe(
      'month',
    );
    expect(() =>
      parseRange({ from: '2026-12-01', to: '2026-12-02', unit: 'day' }),
    ).toThrow();
  });

  it('refuses bad dates, reversed and oversized windows and extra keys', () => {
    for (const query of [
      {},
      { from: '2026-12-01' },
      { from: '2026-13-01', to: '2026-12-31' },
      { from: '2026-02-30', to: '2026-03-01' },
      { from: '2026-12-31', to: '2026-12-01' },
      { from: '2025-01-01', to: '2026-12-31' },
      { from: '2026-12-01', to: '2026-12-31', unit: 'week' },
      { from: '2026-12-01', to: '2026-12-31', extra: '1' },
      { from: ['2026-12-01'], to: '2026-12-31' },
    ]) {
      expect(() => parsePeriod(query)).toThrow();
    }
  });

  it('quotes csv cells and neutralizes formulas', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "x"')).toBe('"say ""x"""');
    expect(csvCell('=1+1')).toBe("'=1+1");
    expect(csvCell('@cmd')).toBe("'@cmd");
    expect(csvCell('-5')).toBe("'-5");
  });
});
