import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { scrubDetails } from '../audit/mask.js';
import type { Permission } from '../authz/permissions.js';
import { FieldCipher } from '../crypto/field-cipher.js';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';

export type OrderView =
  | {
      scope: 'full';
      reference: string;
      status: string;
      paymentStatus: string;
      fulfillmentStatus: string;
      deliveryMethod: string;
      productsTotalFils: string;
      items: { variantId: string; sku: string; quantity: number }[];
    }
  | {
      scope: 'fulfilment';
      reference: string;
      items: { variantId: string; sku: string; quantity: number }[];
    };

export type ContactView = {
  phone?: string;
  address?: string;
  location?: string;
};

@Injectable()
export class StaffOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: FieldCipher,
  ) {}

  async order(
    userId: string,
    orderId: string,
    held: Set<Permission>,
  ): Promise<OrderView | null> {
    const unpaid = held.has('orders:read_unpaid');
    const paid = held.has('orders:read_paid');
    return runAsActor(this.prisma.client, userId, async (tx) => {
      if (unpaid || paid) {
        const rows = await tx.$queryRaw<
          {
            reference: string;
            status: string;
            payment_status: string;
            fulfillment_status: string;
            delivery_method: string;
            products_total_fils: string;
            version_id: string;
          }[]
        >`
          SELECT o.reference, o.status::text AS status, o.payment_status::text AS payment_status,
                 o.fulfillment_status::text AS fulfillment_status, v.delivery_method::text AS delivery_method,
                 v.products_total_fils::text AS products_total_fils, v.id AS version_id
            FROM app.orders o
            JOIN LATERAL (SELECT * FROM app.order_versions WHERE order_id = o.id ORDER BY version_number DESC LIMIT 1) v ON true
           WHERE o.id = ${orderId}::uuid
             AND CASE WHEN EXISTS (SELECT 1 FROM app.sales_handoffs h WHERE h.order_id = o.id)
                      THEN ${paid}::boolean ELSE ${unpaid}::boolean END`;
        if (rows.length === 1) {
          const row = rows[0];
          const items = await tx.$queryRaw<
            { variantId: string; sku: string; quantity: number }[]
          >`
            SELECT variant_id AS "variantId", sku, quantity FROM app.order_items
             WHERE version_id = ${row.version_id}::uuid ORDER BY sku, id`;
          return {
            scope: 'full',
            reference: row.reference,
            status: row.status,
            paymentStatus: row.payment_status,
            fulfillmentStatus: row.fulfillment_status,
            deliveryMethod: row.delivery_method,
            productsTotalFils: row.products_total_fils,
            items,
          } as const;
        }
      }
      if (!held.has('orders:read_fulfilment')) {
        return null;
      }
      const rows = await tx.$queryRaw<
        {
          reference: string;
          variantId: string;
          sku: string;
          quantity: number;
        }[]
      >`
        SELECT o.reference, a.variant_id AS "variantId", oi.sku, sum(a.quantity)::int AS quantity
          FROM app.fulfillment_allocations a
          JOIN app.orders o ON o.id = a.order_id
          JOIN app.order_items oi ON oi.id = a.order_item_id
          JOIN app.inventory i ON i.id = a.inventory_id
          JOIN app.user_location_grants g ON g.location_id = i.location_id
                                          AND g.user_id = ${userId}::uuid AND g.revoked_at IS NULL
         WHERE a.order_id = ${orderId}::uuid AND a.state = 'ACTIVE'
           AND EXISTS (SELECT 1 FROM app.sales_handoffs h WHERE h.order_id = o.id)
         GROUP BY o.reference, a.variant_id, oi.sku
         ORDER BY oi.sku`;
      if (rows.length === 0) {
        return null;
      }
      return {
        scope: 'fulfilment',
        reference: rows[0].reference,
        items: rows.map(({ variantId, sku, quantity }) => ({
          variantId,
          sku,
          quantity,
        })),
      } as const;
    });
  }

  async contact(
    userId: string,
    order: string,
    held: Set<Permission>,
  ): Promise<ContactView | null> {
    const phoneUnpaid = held.has('customers:read_phone_unpaid');
    const phonePaid = held.has('customers:read_phone_paid');
    const placeUnpaid = held.has('customers:read_location_unpaid');
    const placePaid = held.has('customers:read_location_paid');
    return runAsActor(this.prisma.client, userId, async (tx) => {
      const rows = await tx.$queryRaw<
        {
          id: string;
          paid: boolean;
          phone_ciphertext: Buffer;
          encryption_key_version: number;
          address_ciphertext: Buffer | null;
          address_key_version: number | null;
          location_ciphertext: Buffer | null;
          location_key_version: number | null;
        }[]
      >`
        SELECT o.id, h.paid, p.phone_ciphertext, p.encryption_key_version,
               v.address_ciphertext, v.address_key_version,
               l.location_ciphertext, l.key_version AS location_key_version
          FROM app.orders o
          JOIN app.user_phones p ON p.id = o.phone_id
          CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM app.sales_handoffs WHERE order_id = o.id) AS paid) h
          JOIN LATERAL (SELECT * FROM app.order_versions WHERE order_id = o.id ORDER BY version_number DESC LIMIT 1) v ON true
          LEFT JOIN LATERAL (SELECT * FROM app.order_delivery_locations WHERE order_id = o.id
                              ORDER BY recorded_at DESC, id DESC LIMIT 1) l ON true
         WHERE (o.id::text = ${order} OR o.reference = ${order})
           AND CASE WHEN h.paid THEN ${phonePaid}::boolean OR ${placePaid}::boolean ELSE ${phoneUnpaid}::boolean OR ${placeUnpaid}::boolean END`;
      if (rows.length === 0) {
        return null;
      }
      const row = rows[0];
      const showPhone = row.paid ? phonePaid : phoneUnpaid;
      const showPlace = row.paid ? placePaid : placeUnpaid;
      const view: ContactView = {};
      if (showPhone) {
        view.phone = this.cipher.open('user_phones.phone_ciphertext', {
          ciphertext: Buffer.from(row.phone_ciphertext),
          keyVersion: row.encryption_key_version,
        });
      }
      if (
        showPlace &&
        row.address_ciphertext !== null &&
        row.address_key_version !== null
      ) {
        view.address = this.cipher.open('order_versions.address_ciphertext', {
          ciphertext: Buffer.from(row.address_ciphertext),
          keyVersion: row.address_key_version,
        });
      }
      if (
        showPlace &&
        row.location_ciphertext !== null &&
        row.location_key_version !== null
      ) {
        view.location = this.cipher.open(
          'order_delivery_locations.location_ciphertext',
          {
            ciphertext: Buffer.from(row.location_ciphertext),
            keyVersion: row.location_key_version,
          },
        );
      }
      const details = JSON.stringify(
        scrubDetails({
          fields: Object.keys(view).sort((a, b) => (a < b ? -1 : 1)),
        }),
      );
      await tx.$executeRaw`
        INSERT INTO app.audit_logs (actor_kind, actor_id, entity_type, entity_id, action, result, correlation_id, details)
        VALUES ('USER', ${userId}::uuid, 'order', ${row.id}::uuid, 'contact.view', 'SUCCEEDED', ${randomUUID()}::uuid, ${details}::jsonb)`;
      return view;
    });
  }
}
