export const AUDIT_ACTIONS: Readonly<Record<string, readonly string[]>> = {
  category: ['create', 'update', 'archive', 'restore'],
  product: ['create', 'update', 'publish', 'archive', 'restore', 'erase'],
  variant: [
    'create',
    'update',
    'archive',
    'restore',
    'erase',
    '*.set',
    'price.set',
  ],
  product_image: ['create', 'move', 'reject'],
  inventory: ['stock.*', 'stock.initial'],
  supplier: ['create', 'update'],
  supplier_offer: ['create', 'update', 'availability.observe', 'cost.set'],
  warehouse: ['create', 'update'],
  location: ['create', 'update'],
  location_grant: ['grant', 'revoke'],
  order: [
    'create',
    'message_receipt',
    'sales_link_opened',
    'payment.instructions',
    'payment.online_start',
    'payment.online_review',
    'payment.claim',
    'claim.receipt_view',
    'payment.underpayment_notice',
    'payment.verified',
    'payment.late_return_due',
    'payment.evidence_view',
    'order.cancel',
    'order.closed',
    'stock.retaken',
    'supplier_check',
    'supplier_po_create',
    'supplier_confirm',
    'supplier_failure',
    'supplier_po_*',
    'order_version',
    'hold.released',
    'contact.view',
    'fulfilment.prepared',
    'fulfilment.out',
    'fulfilment.delivered',
  ],
  wallet_method: ['wallet.create', 'wallet.payee_view'],
  order_policy: ['policy.create'],
  payment_policy: ['policy.create'],
  refund_policy: ['policy.create'],
  refund: [
    'refund.request',
    'refund.approve',
    'refund.approve_owner',
    'refund.execute',
    'refund.proof_view',
  ],
  report: ['report.export'],
};

export const TRIGGER_ACTIONS: readonly {
  entityType: string;
  action: string;
}[] = [
  { entityType: 'user_role', action: 'role.grant' },
  { entityType: 'user_role', action: 'role.revoke' },
];

export const FINANCE_AUDIT_EVENTS: readonly {
  entityType: string;
  action: string;
}[] = [
  { entityType: 'order', action: 'payment.instructions' },
  { entityType: 'order', action: 'payment.online_start' },
  { entityType: 'order', action: 'payment.online_review' },
  { entityType: 'order', action: 'payment.claim' },
  { entityType: 'order', action: 'claim.receipt_view' },
  { entityType: 'order', action: 'payment.underpayment_notice' },
  { entityType: 'order', action: 'payment.verified' },
  { entityType: 'order', action: 'payment.late_return_due' },
  { entityType: 'order', action: 'payment.evidence_view' },
  { entityType: 'wallet_method', action: 'wallet.payee_view' },
  { entityType: 'refund', action: 'refund.request' },
  { entityType: 'refund', action: 'refund.approve' },
  { entityType: 'refund', action: 'refund.approve_owner' },
  { entityType: 'refund', action: 'refund.execute' },
  { entityType: 'refund', action: 'refund.proof_view' },
];

export type RequiredEvent = {
  event: string;
  entityType: string;
  action: string;
};

export const REQUIRED_EVENTS: readonly RequiredEvent[] = [
  { event: 'PRODUCT_CREATED', entityType: 'product', action: 'create' },
  { event: 'PRODUCT_UPDATED', entityType: 'product', action: 'update' },
  { event: 'PRODUCT_ARCHIVED', entityType: 'product', action: 'archive' },
  { event: 'INVENTORY_RESERVED', entityType: 'order', action: 'create' },
  { event: 'INVENTORY_RELEASED', entityType: 'order', action: 'hold.released' },
  { event: 'INVENTORY_ADJUSTED', entityType: 'inventory', action: 'stock.*' },
  { event: 'ORDER_CREATED', entityType: 'order', action: 'create' },
  { event: 'ORDER_PAID', entityType: 'order', action: 'payment.verified' },
  { event: 'ORDER_CANCELLED', entityType: 'order', action: 'order.cancel' },
  {
    event: 'PAYMENT_STARTED',
    entityType: 'order',
    action: 'payment.instructions',
  },
  {
    event: 'PAYMENT_SUCCEEDED',
    entityType: 'order',
    action: 'payment.verified',
  },
  { event: 'PAYMENT_FAILED', entityType: 'order', action: 'payment.verified' },
  { event: 'REFUND_REQUESTED', entityType: 'refund', action: 'refund.request' },
  { event: 'REFUND_COMPLETED', entityType: 'refund', action: 'refund.execute' },
  { event: 'SUPPLIER_CHECKED', entityType: 'order', action: 'supplier_check' },
  {
    event: 'SUPPLIER_PO_CREATED',
    entityType: 'order',
    action: 'supplier_po_create',
  },
  {
    event: 'SUPPLIER_CONFIRMED',
    entityType: 'order',
    action: 'supplier_confirm',
  },
  {
    event: 'SUPPLIER_FAILED',
    entityType: 'order',
    action: 'supplier_failure',
  },
  {
    event: 'SUPPLIER_PO_STATUS',
    entityType: 'order',
    action: 'supplier_po_*',
  },
  {
    event: 'ADMIN_PERMISSION_CHANGED',
    entityType: 'user_role',
    action: 'role.grant',
  },
  {
    event: 'ADMIN_PERMISSION_CHANGED',
    entityType: 'user_role',
    action: 'role.revoke',
  },
  { event: 'CONTACT_VIEWED', entityType: 'order', action: 'contact.view' },
  {
    event: 'PAYEE_VIEWED',
    entityType: 'wallet_method',
    action: 'wallet.payee_view',
  },
  { event: 'REPORT_EXPORTED', entityType: 'report', action: 'report.export' },
];

export const REQUIRED_SECURITY_EVENTS: readonly {
  event: string;
  types: readonly string[];
}[] = [
  { event: 'USER_LOGIN', types: ['auth.signed_in', 'staff.signed_in'] },
  {
    event: 'USER_LOGIN_FAILED',
    types: ['auth.sign_in_refused', 'staff.sign_in_failed'],
  },
  { event: 'USER_LOGOUT', types: ['session.revoked'] },
];

export const PLANNED_EVENTS: readonly string[] = [
  'PRODUCT_CREATED',
  'PRODUCT_UPDATED',
  'PRODUCT_ARCHIVED',
  'INVENTORY_RESERVED',
  'INVENTORY_RELEASED',
  'INVENTORY_ADJUSTED',
  'ORDER_CREATED',
  'ORDER_PAID',
  'ORDER_CANCELLED',
  'PAYMENT_STARTED',
  'PAYMENT_SUCCEEDED',
  'PAYMENT_FAILED',
  'REFUND_REQUESTED',
  'REFUND_COMPLETED',
  'USER_LOGIN',
  'USER_LOGOUT',
  'USER_LOGIN_FAILED',
  'ADMIN_PERMISSION_CHANGED',
  'PROMOTION_CREATED',
  'PROMOTION_UPDATED',
];

export const KNOWN_GAPS: readonly { event: string; reason: string }[] = [
  { event: 'PROMOTION_CREATED', reason: 'Stage 11 deferred' },
  { event: 'PROMOTION_UPDATED', reason: 'Stage 11 deferred' },
];
