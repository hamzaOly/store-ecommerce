const en = {
  'err.unknown':
    'Something unexpected went wrong (error number {status}). Try again, and if it keeps happening tell the administrator.',
  'err.network':
    'The server could not be reached. Check the connection and try again.',
  'err.signedOut': 'Your session has ended. Sign in again.',
  'err.notFound':
    'This item no longer exists. It may have been deleted. Go back to the list.',
  'err.forbidden':
    'You do not have permission for this action. Ask the store owner to do it.',
  'err.tooMany': 'Too many attempts. Wait a few minutes, then try again.',
  'err.invalid': 'Some values are not valid. Check the fields and try again.',
  'err.invalidImage':
    'The photo is not valid. Use a PNG or JPEG file up to 5 MB, between 16 and 4096 pixels.',
  'err.imagesUnavailable':
    'Photo storage is not set up on this server, so photos cannot be saved.',
  'err.loginTaken':
    'This login name is used by another account. Choose a different one.',
  'conflict.sku_taken':
    'This SKU is used by another item. Change the number, or edit the existing item.',
  'conflict.sku_taken.named':
    'The SKU ({sku}) is used by another item. Change the number, or edit the existing item.',
  'conflict.slug_taken':
    'This slug is used by another product. Choose a different slug.',
  'conflict.code_taken':
    'This code is used by another record. Choose a different code.',
  'conflict.currency_mismatch':
    'This order is in another currency. Choose its currency and enter the amount again.',
  'conflict.wallet_online_only':
    'PayPal payments are confirmed by the system, not recorded by hand.',
  'conflict.duplicate':
    'A record with the same value already exists. Change the value and try again.',
  'conflict.stale':
    'This item changed after you opened it. Open it again and repeat your change.',
  'conflict.version_conflict':
    'The new version must be later than the current one.',
  'conflict.reference_missing':
    'A linked record does not exist. Choose it again.',
  'conflict.reference_archived':
    'The linked record is deleted or archived. Restore it first, or choose another.',
  'conflict.no_active_item':
    'This product has no active item. Add an item or restore one, then publish.',
  'conflict.no_price':
    'No active item has a price yet. Set a price on an item, then publish.',
  'conflict.archived_product': 'This product is deleted. Restore it first.',
  'conflict.draft_product':
    'This product is a draft. Use Publish to put it in the store.',
  'conflict.variant_archived': 'This item is archived. Restore it first.',
  'conflict.variant_mismatch': 'This item does not belong to this product.',
  'conflict.has_active_children':
    'This category has active sub-categories. Archive them first.',
  'conflict.category_cycle':
    'A category cannot be placed under itself or under its own sub-categories.',
  'conflict.image_limit':
    'The product already has the maximum of 10 photos. Remove one first.',
  'conflict.out_of_range':
    'A number is too large or too small. Enter a value within the limit.',
  'conflict.unchanged': 'The value is the same as the current one.',
  'conflict.insufficient_stock':
    'There is not enough stock for this change. Enter a smaller quantity.',
  'conflict.location_inactive': 'This stock location is not active.',
  'conflict.dropshipping_variant':
    'This item is dropshipping, so it holds no stock. Change its mode to Warehouse to add a quantity.',
  'conflict.mode_conflict':
    'The item mode cannot change while it has active supplier offers or stock. Resolve them first.',
  'conflict.operation_key_conflict':
    'This request was already sent with different values. Reload the screen and enter it again.',
  'conflict.already_granted':
    'This person already has access to this location.',
  'conflict.already_revoked': 'This access was already removed.',
  'conflict.self_grant':
    'You cannot grant access to yourself. Ask another owner.',
  'conflict.not_staff': 'Only staff accounts can get this access.',
  'conflict.holds_stock':
    'This location still holds stock. Move the stock out first.',
  'conflict.no_cost': 'The supplier offer has no valid cost. Add a cost first.',
  'conflict.cost_expired': 'The cost has already expired. Enter a later date.',
  'conflict.exceeds_credits':
    'The refund is larger than the verified payments of this order.',
  'conflict.own_request': 'You cannot approve a refund you requested.',
  'conflict.wrong_state':
    'The request is not in the right step for this action.',
  'conflict.reference_exists': 'This refund already has a transfer reference.',
  'conflict.wallet_inactive':
    'This wallet is not the active version. Choose the active wallet.',
} as const;

const ar: Record<keyof typeof en, string> = {
  'err.unknown':
    'حدث خطأ غير متوقع (رقم الخطأ: {status}). حاول مرة ثانية، وإذا تكرر بلّغ المسؤول.',
  'err.network': 'تعذّر الوصول إلى الخادم. تحقّق من الاتصال ثم حاول مجدداً.',
  'err.signedOut': 'انتهت الجلسة. سجّل الدخول من جديد.',
  'err.notFound': 'هذا العنصر لم يعد موجوداً، ربما حُذف. ارجع إلى القائمة.',
  'err.forbidden': 'دورك لا يسمح بهذا الإجراء. اطلب من مالك المتجر تنفيذه.',
  'err.tooMany': 'محاولات كثيرة. انتظر بضع دقائق ثم حاول مجدداً.',
  'err.invalid': 'بعض القيم غير صالحة. راجع الحقول وحاول مجدداً.',
  'err.invalidImage':
    'الصورة غير صالحة. استخدم ملف PNG أو JPEG لا يزيد عن 5 ميغابايت، وأبعاده بين 16 و4096 بكسل.',
  'err.imagesUnavailable':
    'تخزين الصور غير مهيّأ على هذا الخادم، لذلك لا يمكن حفظ الصور.',
  'err.loginTaken': 'اسم الدخول مستخدم لحساب آخر. اختر اسماً غيره.',
  'conflict.sku_taken':
    'رقم الـ SKU مستخدم لصنف ثاني. غيّر الرقم أو عدّل الصنف الموجود.',
  'conflict.sku_taken.named':
    'رقم الـ SKU ‏({sku}) مستخدم لصنف ثاني. غيّر الرقم أو عدّل الصنف الموجود.',
  'conflict.slug_taken': 'المعرّف مستخدم لمنتج ثاني. اختر معرّف غيره.',
  'conflict.code_taken': 'الرمز مستخدم لسجل آخر. اختر رمزاً غيره.',
  'conflict.currency_mismatch':
    'هذا الطلب بعملة أخرى. اختر عملته وأدخل المبلغ من جديد.',
  'conflict.wallet_online_only': 'دفعات PayPal يؤكدها النظام ولا تُسجّل يدوياً.',
  'conflict.duplicate': 'يوجد سجل بنفس القيمة. غيّر القيمة وحاول مجدداً.',
  'conflict.stale': 'تغيّر هذا العنصر بعد أن فتحته. افتحه من جديد وكرّر تعديلك.',
  'conflict.version_conflict': 'يجب أن يكون الإصدار الجديد أحدث من الحالي.',
  'conflict.reference_missing': 'سجل مرتبط غير موجود. اخترْه من جديد.',
  'conflict.reference_archived':
    'السجل المرتبط محذوف أو مؤرشف. استعده أولاً أو اختر غيره.',
  'conflict.no_active_item':
    'ما في صنف فعّال بهذا المنتج. أضف صنفاً أو استعد صنفاً ثم انشر.',
  'conflict.no_price': 'ما في سعر لأي صنف فعّال. حدّد سعراً لصنف ثم انشر.',
  'conflict.archived_product': 'هذا المنتج محذوف. استعده أولاً.',
  'conflict.draft_product':
    'هذا المنتج مسودة. استخدم زر «انشر» لعرضه في المتجر.',
  'conflict.variant_archived': 'هذا الصنف مؤرشف. استعده أولاً.',
  'conflict.variant_mismatch': 'هذا الصنف لا يتبع هذا المنتج.',
  'conflict.has_active_children':
    'لهذا التصنيف تصنيفات فرعية فعّالة. أرشفها أولاً.',
  'conflict.category_cycle':
    'لا يمكن وضع التصنيف تحت نفسه أو تحت أحد تصنيفاته الفرعية.',
  'conflict.image_limit': 'للمنتج 10 صور وهذا هو الحد الأقصى. أزل صورة أولاً.',
  'conflict.out_of_range': 'رقم أكبر أو أصغر من المسموح. أدخل قيمة ضمن الحد.',
  'conflict.unchanged': 'القيمة نفس القيمة الحالية.',
  'conflict.insufficient_stock': 'المخزون لا يكفي لهذا التغيير. أدخل كمية أقل.',
  'conflict.location_inactive': 'موقع المخزون هذا غير فعّال.',
  'conflict.dropshipping_variant':
    'هذا الصنف بنمط الشحن المباشر، فلا يحتفظ بمخزون. غيّر نمطه إلى المستودع لإضافة كمية.',
  'conflict.mode_conflict':
    'لا يمكن تغيير نمط الصنف وهو مرتبط بعروض موردين فعّالة أو بمخزون. عالجها أولاً.',
  'conflict.operation_key_conflict':
    'أُرسل هذا الطلب سابقاً بقيم مختلفة. حدّث الشاشة وأدخله من جديد.',
  'conflict.already_granted': 'لهذا الشخص صلاحية الوصول لهذا الموقع من قبل.',
  'conflict.already_revoked': 'هذه الصلاحية أُزيلت من قبل.',
  'conflict.self_grant': 'لا يمكنك منح الصلاحية لنفسك. اطلب من مالك آخر.',
  'conflict.not_staff': 'هذه الصلاحية لحسابات الموظفين فقط.',
  'conflict.holds_stock': 'الموقع ما زال فيه مخزون. انقل المخزون خارجه أولاً.',
  'conflict.no_cost': 'عرض المورّد بلا تكلفة صالحة. أضف تكلفة أولاً.',
  'conflict.cost_expired': 'انتهت صلاحية التكلفة. أدخل تاريخاً لاحقاً.',
  'conflict.exceeds_credits':
    'مبلغ الاسترجاع أكبر من الدفعات المؤكدة لهذا الطلب.',
  'conflict.own_request': 'لا يمكنك الموافقة على استرجاع طلبته بنفسك.',
  'conflict.wrong_state': 'الطلب ليس في الخطوة المناسبة لهذا الإجراء.',
  'conflict.reference_exists': 'لهذا الاسترجاع مرجع تحويل من قبل.',
  'conflict.wallet_inactive':
    'هذه المحفظة ليست النسخة الفعّالة. اختر المحفظة الفعّالة.',
};

export const ERRORS = { en, ar };
