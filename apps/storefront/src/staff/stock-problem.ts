import { StaffApiError } from './api';

export function stockProblem(error: unknown): unknown {
  return error instanceof StaffApiError && error.code === 'forbidden'
    ? new StaffApiError(409, 'conflict', 'no_location_grant')
    : error;
}
