import { staffApi, type Product, type Variant } from './api';
import { useStaffLocale } from './i18n/locale';
import { useStaffLoad } from './useStaffLoad';

type Need = { key: string; text: string };

export function Unfinished({
  product,
  tick,
}: {
  product: Product & { variants: Variant[] };
  tick: number;
}) {
  const { t } = useStaffLocale();
  const stamp = product.variants.map((v) => `${v.updatedAt}${v.status}`);
  const found = useStaffLoad(
    async (signal) => {
      const active = product.variants.filter((v) => v.status === 'ACTIVE');
      const images = await staffApi.images(product.id, signal);
      const rows = await Promise.all(
        active.map(async (v) => ({
          sku: v.sku,
          priced: (await staffApi.prices(v.id, signal)).items.some(
            (p) => p.current,
          ),
          stocked:
            v.fulfillmentMode === 'DROPSHIPPING' ||
            (await staffApi.balances(v.id, signal)).items.some(
              (r) => r.onHand > 0,
            ),
        })),
      );
      const needs: Need[] = [];
      if (active.length === 0) {
        needs.push({
          key: 'item',
          text: t(
            product.variants.length === 0 ? 'needs.item' : 'needs.archived',
          ),
        });
      }
      for (const row of rows) {
        if (!row.priced) {
          needs.push({
            key: `price-${row.sku}`,
            text: t('needs.price', { sku: row.sku }),
          });
        }
        if (!row.stocked) {
          needs.push({
            key: `stock-${row.sku}`,
            text: t('needs.stock', { sku: row.sku }),
          });
        }
      }
      if (!images.items.some((i) => i.scanStatus !== 'REJECTED')) {
        needs.push({ key: 'image', text: t('needs.image') });
      }
      return needs;
    },
    `needs:${product.id}:${product.updatedAt}:${stamp.join(',')}:${tick}`,
  );
  const draft = product.status === 'DRAFT';
  if (
    product.status === 'ARCHIVED' ||
    found.state.status !== 'ready' ||
    (found.state.data.length === 0 && !draft)
  ) {
    return null;
  }
  const title = t(draft ? 'needs.draftTitle' : 'needs.title');
  return (
    <section className="panel" aria-label={title}>
      <h3>{title}</h3>
      {found.state.data.length === 0 ? <p>{t('needs.ready')}</p> : null}
      <ul className="plain">
        {found.state.data.map((need) => (
          <li key={need.key}>{need.text}</li>
        ))}
      </ul>
    </section>
  );
}
