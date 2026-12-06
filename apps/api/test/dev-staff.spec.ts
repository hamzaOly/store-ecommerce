import { DEV_ROLES, assertDevelopment } from '../scripts/dev-staff.ts';

describe('dev staff script', () => {
  it('refuses production', () => {
    expect(() => assertDevelopment({ NODE_ENV: 'production' })).toThrow(
      /refused/,
    );
  });

  it('allows development and unset environments', () => {
    expect(() => assertDevelopment({ NODE_ENV: 'development' })).not.toThrow();
    expect(() => assertDevelopment({})).not.toThrow();
  });

  it('covers the owner, Finance and Sales families', () => {
    expect(DEV_ROLES.map((r) => r.family)).toEqual([
      'STORE_OWNER',
      'FINANCE',
      'SALES',
    ]);
    for (const role of DEV_ROLES) {
      expect(role.login).toMatch(/^[a-z][a-z0-9._-]{2,31}$/);
    }
  });
});
