import { BadRequestException } from '@nestjs/common';
import {
  parseGrantCreate,
  parseLocationCreate,
  parseLocationStatus,
  parseWarehouseCreate,
  parseWarehousePatch,
} from './warehouse-admin.input.js';

const ID = '00000000-0000-4000-8000-000000000001';
const BASE = { code: 'WH-1', nameAr: 'x', nameEn: 'y' };

const refused = (work: () => unknown) =>
  expect(work).toThrow(BadRequestException);

describe('warehouse admin input', () => {
  it('parses a warehouse with optional fields', () => {
    expect(parseWarehouseCreate(BASE)).toEqual(BASE);
    const full = parseWarehouseCreate({
      ...BASE,
      addressText: 'a',
      latitude: 29.5,
      longitude: -47.5,
      contactPhone: '+962790000000',
      contactEmail: 'a@b.test',
    });
    expect(full.latitude).toBe(29.5);
    expect(full.contactPhone).toBe('+962790000000');
  });

  it('refuses bad codes, contacts and coordinates', () => {
    for (const code of ['wh-1', 'A', '-W1', 'W 1', `W${'1'.repeat(32)}`]) {
      refused(() => parseWarehouseCreate({ ...BASE, code }));
    }
    for (const contactPhone of ['123', '+0123456789', '+96279', 'x', '']) {
      refused(() => parseWarehouseCreate({ ...BASE, contactPhone }));
    }
    for (const contactEmail of ['nope', 'a@b', '@b.test', 'a b@c.test', '']) {
      refused(() => parseWarehouseCreate({ ...BASE, contactEmail }));
    }
    refused(() => parseWarehouseCreate({ ...BASE, latitude: 1 }));
    refused(() =>
      parseWarehouseCreate({ ...BASE, latitude: 91, longitude: 0 }),
    );
    refused(() =>
      parseWarehouseCreate({ ...BASE, latitude: 0, longitude: 180.5 }),
    );
    refused(() =>
      parseWarehouseCreate({ ...BASE, latitude: Number.NaN, longitude: 0 }),
    );
    refused(() => parseWarehouseCreate({ ...BASE, status: 'ACTIVE' }));
    refused(() => parseWarehouseCreate({ ...BASE, nameEn: '  ' }));
    refused(() => parseWarehouseCreate(null));
  });

  it('needs a version and at least one change, and allows clearing', () => {
    expect(parseWarehousePatch({ expectedVersion: 2, nameEn: 'n' })).toEqual({
      expectedVersion: 2,
      nameEn: 'n',
    });
    const cleared = parseWarehousePatch({
      expectedVersion: 1,
      addressText: null,
      latitude: null,
      longitude: null,
    });
    expect(cleared.addressText).toBeNull();
    expect(cleared.latitude).toBeNull();
    refused(() => parseWarehousePatch({ expectedVersion: 1 }));
    refused(() => parseWarehousePatch({ nameEn: 'n' }));
    for (const expectedVersion of [0, -1, 1.5, '1', null]) {
      refused(() => parseWarehousePatch({ expectedVersion, nameEn: 'n' }));
    }
    refused(() => parseWarehousePatch({ expectedVersion: 1, latitude: null }));
    refused(() =>
      parseWarehousePatch({ expectedVersion: 1, latitude: 1, longitude: null }),
    );
    refused(() => parseWarehousePatch({ expectedVersion: 1, code: 'NEW' }));
    expect(
      parseWarehousePatch({ expectedVersion: 1, status: 'ACTIVE' }).status,
    ).toBe('ACTIVE');
    refused(() => parseWarehousePatch({ expectedVersion: 1, status: 'X' }));
  });

  it('parses locations and grants', () => {
    expect(parseLocationCreate({ code: 'A1' })).toEqual({ code: 'A1' });
    expect(parseLocationCreate({ code: '7' })).toEqual({ code: '7' });
    for (const code of ['a1', '', '-A', `A${'1'.repeat(32)}`]) {
      refused(() => parseLocationCreate({ code }));
    }
    refused(() => parseLocationCreate({ code: 'A1', extra: 1 }));
    expect(parseLocationStatus({ status: 'INACTIVE' }).status).toBe('INACTIVE');
    refused(() => parseLocationStatus({ status: 'ARCHIVED' }));
    expect(parseGrantCreate({ userId: ID })).toEqual({ userId: ID });
    refused(() => parseGrantCreate({ userId: 'x' }));
    refused(() => parseGrantCreate({ userId: ID, extra: 1 }));
  });
});
