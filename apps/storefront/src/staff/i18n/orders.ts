const en = {
  'orders.forbidden': 'You do not have permission to see this list.',
  'orders.error': 'Could not load the orders.',
  'orders.detailForbidden': 'You do not have permission to see this order.',
  'orders.detailError': 'Could not load the order.',
  'orders.backToList': 'Back to orders',
  'orders.order': 'Order',
  'orders.message': 'Message',
  'orders.payment': 'Payment',
  'orders.fulfillment': 'Fulfillment',
  'orders.delivery': 'Delivery',
  'orders.holds': 'Stock holds',
  'orders.sku': 'SKU',
  'orders.name': 'Name',
  'orders.qty': 'Qty',
  'orders.lineTotal': 'Line total',
  'orders.items': 'Order items',
  'orders.reference': 'Reference',
  'orders.open': 'Open {reference}',
  'orders.emptyFinance':
    'No orders. New orders appear here until their payment is verified.',
  'orders.emptySales':
    'No orders yet. Orders appear here after Finance confirms the payment.',
  'orders.count': '{count} orders',
} as const;

const ar: Record<keyof typeof en, string> = {
  'orders.forbidden': 'ليست لديك صلاحية لعرض هذه القائمة.',
  'orders.error': 'تعذّر تحميل الطلبات.',
  'orders.detailForbidden': 'ليست لديك صلاحية لعرض هذا الطلب.',
  'orders.detailError': 'تعذّر تحميل الطلب.',
  'orders.backToList': 'العودة إلى الطلبات',
  'orders.order': 'الطلب',
  'orders.message': 'الرسالة',
  'orders.payment': 'الدفع',
  'orders.fulfillment': 'التنفيذ',
  'orders.delivery': 'التسليم',
  'orders.holds': 'حجوزات المخزون',
  'orders.sku': 'رمز الصنف',
  'orders.name': 'الاسم',
  'orders.qty': 'الكمية',
  'orders.lineTotal': 'إجمالي السطر',
  'orders.items': 'بنود الطلب',
  'orders.reference': 'الرقم المرجعي',
  'orders.open': 'فتح {reference}',
  'orders.emptyFinance':
    'لا توجد طلبات. تظهر الطلبات الجديدة هنا إلى أن يتم التحقق من دفعها.',
  'orders.emptySales':
    'لا توجد طلبات بعد. تظهر الطلبات هنا بعد أن تؤكد المالية الدفع.',
  'orders.count': '{count} طلب',
};

export const ORDERS = { en, ar };
