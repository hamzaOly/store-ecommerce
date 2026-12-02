type Cause = {
  originalCode?: string;
  originalMessage?: string;
  constraint?: unknown;
};

function cause(error: unknown): Cause | undefined {
  const meta = (error as { meta?: { driverAdapterError?: { cause?: Cause } } })
    .meta;
  return meta?.driverAdapterError?.cause;
}

export function databaseCode(error: unknown): string | undefined {
  return cause(error)?.originalCode;
}

export function databaseMessage(error: unknown): string {
  return cause(error)?.originalMessage ?? '';
}

export function databaseConstraint(error: unknown): string {
  const constraint = cause(error)?.constraint;
  if (constraint === undefined || constraint === null) {
    return '';
  }
  return typeof constraint === 'string'
    ? constraint
    : JSON.stringify(constraint);
}
