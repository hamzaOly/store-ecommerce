import { staffApi, StaffApiError, type Mode, type ProductFields } from './api';
import { encode } from './file';

export function stockProblem(error: unknown): unknown {
  return error instanceof StaffApiError && error.code === 'forbidden'
    ? new StaffApiError(409, 'conflict', 'no_location_grant')
    : error;
}

export type Step = 'product' | 'item' | 'stock' | 'image' | 'price';

export type Whole = {
  product: ProductFields;
  sku: string;
  mode: Mode;
  fils: number;
  quantity: number;
  image: File | null;
};

export type Progress = {
  step: Step | null;
  productId?: string;
  variantId?: string;
  stocked?: boolean;
  imaged?: boolean;
  priced?: boolean;
};

export async function createWhole(
  input: Whole,
  progress: Progress,
): Promise<string> {
  if (progress.productId === undefined) {
    progress.step = 'product';
    progress.productId = (await staffApi.createProduct(input.product)).id;
  }
  const productId = progress.productId;
  if (progress.variantId === undefined) {
    progress.step = 'item';
    progress.variantId = (
      await staffApi.createVariant(productId, input.sku, input.mode, {})
    ).id;
  }
  const variantId = progress.variantId;
  if (
    input.quantity > 0 &&
    input.mode !== 'DROPSHIPPING' &&
    progress.stocked !== true
  ) {
    progress.step = 'stock';
    const [location] = await staffApi.locations();
    if (location === undefined) {
      throw new StaffApiError(409, 'conflict', 'no_location');
    }
    await staffApi
      .moveStock({
        variantId,
        locationId: location.id,
        reason: 'INITIAL',
        delta: input.quantity,
        operationKey: `initial-${variantId}`,
      })
      .catch((error: unknown) => {
        throw stockProblem(error);
      });
    progress.stocked = true;
  }
  if (input.image !== null && progress.imaged !== true) {
    progress.step = 'image';
    await staffApi.uploadImage(productId, await encode(input.image), variantId);
    progress.imaged = true;
  }
  if (progress.priced !== true) {
    progress.step = 'price';
    await staffApi.setPrice(variantId, input.fils);
    progress.priced = true;
  }
  progress.step = null;
  return productId;
}
