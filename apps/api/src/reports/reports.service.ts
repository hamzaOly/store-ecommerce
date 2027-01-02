import { Injectable } from '@nestjs/common';
import { recordAudit } from '../audit/audit-trail.js';
import { runAsActor } from '../database/actor-context.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Currency } from '../money/currency.js';
import { csvCell, type Period } from './reports.input.js';

const ZONE = 'Asia/Amman';
const CSV_LIMIT = 10_000;

export type RevenueRow = {
  period: string;
  receiptsFils: number;
  refundsFils: number;
  expensesFils: number;
  supplierCostFils: number;
  profitFils: number;
};

export type RevenueReport = {
  from: string;
  to: string;
  unit: string;
  currency: Currency;
  rows: RevenueRow[];
  totals: Omit<RevenueRow, 'period'>;
  notes: string[];
};

export type SupplierLine = {
  supplierId: string;
  supplierName: string;
  purchaseOrders: number;
  orderedQuantity: number;
  confirmedQuantity: number;
  confirmedCostFils: number;
  receivedQuantity: number;
  unreceivedQuantity: number;
  failedQuantity: number;
};

export type OpenRefund = {
  id: string;
  orderReference: string;
  amountFils: number;
  currency: string;
  reason: string;
  status: string;
  ageHours: number;
};

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async revenue(
    actor: string,
    period: Period & { currency: Currency },
  ): Promise<RevenueReport> {
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const posted = await tx.$queryRaw<
        { bucket: string; kind: string; sum: bigint }[]
      >`
        SELECT to_char(date_trunc(${period.unit}::text, created_at AT TIME ZONE ${ZONE}::text), 'YYYY-MM-DD') AS bucket,
               kind::text AS kind, sum(amount_fils) AS sum
          FROM app.financial_postings
         WHERE currency = ${period.currency}
           AND created_at >= (${period.from}::date)::timestamp AT TIME ZONE ${ZONE}::text
           AND created_at < ((${period.to}::date + 1)::timestamp AT TIME ZONE ${ZONE}::text)
         GROUP BY 1, 2`;
      const costs = await tx.$queryRaw<{ bucket: string; sum: bigint }[]>`
        SELECT to_char(date_trunc(${period.unit}::text, confirmed_at AT TIME ZONE ${ZONE}::text), 'YYYY-MM-DD') AS bucket,
               sum(accepted_quantity::bigint * confirmed_unit_cost_fils) AS sum
          FROM app.supplier_confirmations
         WHERE ${period.currency} = 'JOD'
           AND confirmed_at >= (${period.from}::date)::timestamp AT TIME ZONE ${ZONE}::text
           AND confirmed_at < ((${period.to}::date + 1)::timestamp AT TIME ZONE ${ZONE}::text)
         GROUP BY 1`;
      const byBucket = new Map<string, RevenueRow>();
      const row = (bucket: string): RevenueRow => {
        let found = byBucket.get(bucket);
        if (found === undefined) {
          found = {
            period: bucket,
            receiptsFils: 0,
            refundsFils: 0,
            expensesFils: 0,
            supplierCostFils: 0,
            profitFils: 0,
          };
          byBucket.set(bucket, found);
        }
        return found;
      };
      for (const p of posted) {
        const r = row(p.bucket);
        const value = Number(p.sum);
        if (p.kind === 'CUSTOMER_RECEIPT') {
          r.receiptsFils += value;
        } else if (p.kind === 'CUSTOMER_REFUND') {
          r.refundsFils += value;
        } else {
          r.expensesFils += value;
        }
      }
      for (const c of costs) {
        row(c.bucket).supplierCostFils += Number(c.sum);
      }
      const rows = [...byBucket.values()].sort((a, b) =>
        a.period.localeCompare(b.period),
      );
      const totals = {
        receiptsFils: 0,
        refundsFils: 0,
        expensesFils: 0,
        supplierCostFils: 0,
        profitFils: 0,
      };
      for (const r of rows) {
        r.profitFils =
          r.receiptsFils + r.refundsFils + r.expensesFils - r.supplierCostFils;
        totals.receiptsFils += r.receiptsFils;
        totals.refundsFils += r.refundsFils;
        totals.expensesFils += r.expensesFils;
        totals.supplierCostFils += r.supplierCostFils;
        totals.profitFils += r.profitFils;
      }
      return {
        from: period.from,
        to: period.to,
        unit: period.unit,
        currency: period.currency,
        rows,
        totals,
        notes: [
          'Refunds and expenses are negative amounts; profit is receipts plus refunds plus expenses minus confirmed supplier cost.',
          'Warehouse stock cost is not included: the cost recognition rule is pending owner.',
          'Each report covers one currency only; amounts are never converted. Supplier costs and store expenses are kept in JOD.',
          'Periods use the Asia/Amman calendar.',
        ],
      };
    });
  }

  async suppliers(actor: string): Promise<{ items: SupplierLine[] }> {
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const rows = await tx.$queryRaw<
        {
          id: string;
          name: string;
          pos: bigint;
          ordered: bigint;
          confirmed: bigint;
          cost: bigint;
          received: bigint;
          failed: bigint;
        }[]
      >`
        SELECT s.id, s.name_en AS name,
               count(DISTINCT po.id) AS pos,
               coalesce(sum(i.quantity), 0) AS ordered,
               coalesce(sum(c.accepted_quantity), 0) AS confirmed,
               coalesce(sum(c.accepted_quantity::bigint * c.confirmed_unit_cost_fils), 0) AS cost,
               coalesce(sum((SELECT coalesce(sum(r.received_quantity), 0) FROM app.supplier_receipts r WHERE r.purchase_order_item_id = i.id)), 0) AS received,
               coalesce(sum((SELECT coalesce(sum(f.affected_quantity), 0) FROM app.supplier_failures f WHERE f.purchase_order_item_id = i.id)), 0) AS failed
          FROM app.suppliers s
          JOIN app.supplier_purchase_orders po ON po.supplier_id = s.id
          JOIN app.supplier_purchase_order_items i ON i.purchase_order_id = po.id
          LEFT JOIN app.supplier_confirmations c ON c.purchase_order_item_id = i.id
         GROUP BY s.id, s.name_en
         ORDER BY s.name_en, s.id`;
      return {
        items: rows.map((r) => ({
          supplierId: r.id,
          supplierName: r.name,
          purchaseOrders: Number(r.pos),
          orderedQuantity: Number(r.ordered),
          confirmedQuantity: Number(r.confirmed),
          confirmedCostFils: Number(r.cost),
          receivedQuantity: Number(r.received),
          unreceivedQuantity: Number(r.confirmed) - Number(r.received),
          failedQuantity: Number(r.failed),
        })),
      };
    });
  }

  async openRefunds(actor: string): Promise<{
    items: OpenRefund[];
    byStatus: Record<string, number>;
  }> {
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const rows = await tx.$queryRaw<
        {
          id: string;
          reference: string;
          amount: bigint;
          currency: string;
          reason: string;
          status: string;
          hours: number;
        }[]
      >`
        SELECT r.id, o.reference, r.amount_fils AS amount,
               (SELECT currency FROM app.order_versions v WHERE v.order_id = o.id ORDER BY v.version_number DESC LIMIT 1) AS currency,
               r.reason::text AS reason, r.status::text AS status,
               floor(extract(epoch FROM (clock_timestamp() - r.requested_at)) / 3600)::int AS hours
          FROM app.refund_requests r JOIN app.orders o ON o.id = r.order_id
         WHERE r.status NOT IN ('VERIFIED_COMPLETE', 'FAILED')
         ORDER BY r.requested_at, r.id
         LIMIT 200`;
      const byStatus: Record<string, number> = {};
      for (const r of rows) {
        byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
      }
      return {
        items: rows.map((r) => ({
          id: r.id,
          orderReference: r.reference,
          amountFils: Number(r.amount),
          currency: r.currency,
          reason: r.reason,
          status: r.status,
          ageHours: r.hours,
        })),
        byStatus,
      };
    });
  }

  async postingsCsv(actor: string, period: Period): Promise<string> {
    return runAsActor(this.prisma.client, actor, async (tx) => {
      const rows = await tx.$queryRaw<
        {
          key: string;
          at: Date;
          kind: string;
          amount: bigint;
          currency: string;
          reference: string | null;
          refund: string | null;
          reversal: string | null;
        }[]
      >`
        SELECT p.posting_key AS key, p.created_at AS at, p.kind::text AS kind, p.amount_fils AS amount, p.currency,
               o.reference, p.refund_request_id AS refund, p.reversal_of AS reversal
          FROM app.financial_postings p LEFT JOIN app.orders o ON o.id = p.order_id
         WHERE p.created_at >= (${period.from}::date)::timestamp AT TIME ZONE ${ZONE}::text
           AND p.created_at < ((${period.to}::date + 1)::timestamp AT TIME ZONE ${ZONE}::text)
         ORDER BY p.created_at, p.id
         LIMIT ${CSV_LIMIT}`;
      await recordAudit(tx, {
        actorId: actor,
        entityType: 'report',
        entityId: actor,
        action: 'report.export',
        details: { from: period.from, to: period.to, rows: rows.length },
      });
      const lines = [
        'posting_key,created_at,kind,amount_minor,order_reference,refund_request,reversal_of,currency',
      ];
      for (const r of rows) {
        lines.push(
          [
            csvCell(r.key),
            r.at.toISOString(),
            r.kind,
            r.amount.toString(),
            csvCell(r.reference ?? ''),
            r.refund ?? '',
            r.reversal ?? '',
            r.currency,
          ].join(','),
        );
      }
      return `${lines.join('\n')}\n`;
    });
  }
}
