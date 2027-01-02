import { Test } from '@nestjs/testing';
import { CryptoModule } from '../../src/crypto/crypto.module.js';
import { FieldCipher } from '../../src/crypto/field-cipher.js';
import { PhoneIndex } from '../../src/crypto/phone.js';
import { runAsActor } from '../../src/database/actor-context.js';
import {
  createPrismaClient,
  databaseOptions,
} from '../../src/database/prisma.service.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';

class Rollback extends Error {}

describe('field encryption and phone index with the database (db)', () => {
  let db: PrismaClient;
  let cipher: FieldCipher;
  let phones: PhoneIndex;

  beforeAll(async () => {
    db = createPrismaClient({ ...databaseOptions(), max: 1 });
    const moduleRef = await Test.createTestingModule({
      imports: [CryptoModule],
    }).compile();
    cipher = moduleRef.get(FieldCipher);
    phones = moduleRef.get(PhoneIndex);
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it('stores an encrypted verified phone that the schema accepts and decrypts', async () => {
    await expect(
      runAsActor(db, null, async (tx) => {
        const user = await tx.user.create({
          data: { kind: 'CUSTOMER', locale: 'ar' },
        });
        const sealed = cipher.seal(
          'user_phones.phone_ciphertext',
          '+962790000001',
        );
        const index = phones.index('+962790000001');
        const phone = await tx.userPhone.create({
          data: {
            userId: user.id,
            phoneCiphertext: new Uint8Array(sealed.ciphertext),
            encryptionKeyVersion: sealed.keyVersion,
            phoneBlindIndex: new Uint8Array(index.index),
            blindIndexKeyVersion: index.keyVersion,
          },
        });
        await tx.$executeRaw`UPDATE app.user_phones SET verified_at = clock_timestamp() WHERE id = ${phone.id}::uuid`;
        const stored = await tx.userPhone.findUniqueOrThrow({
          where: { id: phone.id },
        });
        expect(
          cipher.open('user_phones.phone_ciphertext', {
            ciphertext: Buffer.from(stored.phoneCiphertext),
            keyVersion: stored.encryptionKeyVersion,
          }),
        ).toBe('+962790000001');
        expect(
          Buffer.from(stored.phoneCiphertext).includes('962790000001'),
        ).toBe(false);
        throw new Rollback('clean');
      }),
    ).rejects.toBeInstanceOf(Rollback);
  });

  it('finds one verified owner for two spellings of the same number', async () => {
    await expect(
      runAsActor(db, null, async (tx) => {
        const verified = async (spelling: string): Promise<void> => {
          const user = await tx.user.create({
            data: { kind: 'CUSTOMER', locale: 'en' },
          });
          const sealed = cipher.seal(
            'user_phones.phone_ciphertext',
            '+962790000002',
          );
          const index = phones.index(spelling);
          const phone = await tx.userPhone.create({
            data: {
              userId: user.id,
              phoneCiphertext: new Uint8Array(sealed.ciphertext),
              encryptionKeyVersion: sealed.keyVersion,
              phoneBlindIndex: new Uint8Array(index.index),
              blindIndexKeyVersion: index.keyVersion,
            },
          });
          await tx.$executeRaw`UPDATE app.user_phones SET verified_at = clock_timestamp() WHERE id = ${phone.id}::uuid`;
        };
        await verified('+962790000002');
        await expect(verified('+962 79-000-0002')).rejects.toMatchObject({
          code: 'P2010',
          meta: {
            driverAdapterError: {
              cause: {
                originalCode: '23505',
                constraint: { index: 'user_phones_verified_blind_index_key' },
              },
            },
          },
        });
        throw new Rollback('clean');
      }),
    ).rejects.toBeInstanceOf(Rollback);
  });
});
