import {
  Controller,
  Get,
  NotFoundException,
  Param,
  Query,
} from '@nestjs/common';
import { invalid } from '../auth/body.js';
import { parseCurrency } from '../money/currency.js';
import {
  CatalogService,
  SORTS,
  type CategoryView,
  type ProductDetail,
  type ProductPage,
  type ProductQuery,
  type Sort,
} from './catalog.service.js';

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const ALLOWED = new Set(['q', 'category', 'sort', 'page', 'currency']);
const MAX_PAGE = 1000;
const MAX_QUERY = 64;

export function parseProductQuery(raw: Record<string, unknown>): ProductQuery {
  for (const [key, value] of Object.entries(raw)) {
    if (!ALLOWED.has(key) || typeof value !== 'string') {
      throw invalid();
    }
  }
  const q = typeof raw.q === 'string' ? raw.q.trim() : undefined;
  if (q !== undefined && q.length > MAX_QUERY) {
    throw invalid();
  }
  const category = raw.category as string | undefined;
  if (
    category !== undefined &&
    (category.length > 120 || !SLUG.test(category))
  ) {
    throw invalid();
  }
  const sort = (raw.sort ?? 'newest') as string;
  if (!(SORTS as readonly string[]).includes(sort)) {
    throw invalid();
  }
  const pageText = (raw.page ?? '1') as string;
  if (!/^[1-9][0-9]{0,3}$/.test(pageText) || Number(pageText) > MAX_PAGE) {
    throw invalid();
  }
  return {
    q: q === '' ? undefined : q,
    category,
    sort: sort as Sort,
    page: Number(pageText),
    currency: parseCurrency(raw.currency),
  };
}

@Controller('catalog')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('categories')
  categories(): Promise<CategoryView[]> {
    return this.catalog.categories();
  }

  @Get('products')
  products(@Query() raw: Record<string, unknown>): Promise<ProductPage> {
    return this.catalog.products(parseProductQuery(raw));
  }

  @Get('products/:slug')
  async product(
    @Param('slug') slug: string,
    @Query() raw: Record<string, unknown>,
  ): Promise<ProductDetail> {
    const currency = parseCurrency(raw.currency);
    if (slug.length > 120 || !SLUG.test(slug)) {
      throw new NotFoundException({ error: 'not_found' });
    }
    const found = await this.catalog.product(slug, currency);
    if (found === null) {
      throw new NotFoundException({ error: 'not_found' });
    }
    return found;
  }
}
