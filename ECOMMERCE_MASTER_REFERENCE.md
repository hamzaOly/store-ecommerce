# مرجع مشروع المتجر الإلكتروني — AGENTS.md

**الإصدار:** 1.2
**تاريخ المرجع:** 2026-11-21
**الأسواق المستهدفة:** الأردن والكويت  
**الحالة:** خطة معمارية وتنفيذية أولية، لا يوجد كود منفّذ أو مختبَر بعد.  
**الغرض:** مرجع أساسي لصاحب المشروع ووكلاء البرمجة داخل VS Code، بمن فيهم OpenAI Codex.  
**اللغة الأساسية:** العربية، مع دعم الإنجليزية في المتجر.

> هذا الملف يجمع المتطلبات الأصلية للمشروع والخطة المتفق عليها من 15 مرحلة (0–14)، ويضيف قواعد واضحة لسلوك وكيل البرمجة والاختبارات وبوابات الموافقة. لا يجوز لوكيل أن يدّعي نجاح اختبار لم يُشغِّله، أو أن يصف النظام بأنه آمن 100%.

---

## أ. تعليمات إلزامية لوكيل البرمجة (Agent Contract)

1. **اقرأ هذا الملف قبل بدء العمل**؛ اعتبره مرجع المتطلبات الأساسي، مع احترام تعليمات المستخدم الأحدث إذا عدّلت قرارًا قائمًا.
2. **التنفيذ مرحلي:** نفّذ المرحلة الحالية فقط. قبل الانتقال إلى التالية، سلّم نتائج الاختبارات والأدلة والمخاطر المتبقية، وانتظر موافقة صاحب المشروع. لا تتجاوز مرحلة دون اعتماد.
3. **لا تكتب ميزة دون اختبارات ملائمة:** أضف Unit وIntegration وAPI وE2E وSecurity وConcurrency بحسب المخاطر؛ اختبر مسارات النجاح والفشل وإعادة المحاولة.
4. **لا تتجاوز الاختبارات الفاشلة أو تُخْفِها:** اعرض الأمر الذي شُغِّل والنتيجة الحقيقية؛ إذا تعذر التشغيل فاذكر السبب والاختبارات التي لم تُشغَّل.
5. **أمان افتراضي:** لا تضع أسرارًا في الواجهة أو المستودع؛ لا تستخدم بيانات بطاقات حقيقية أو بيانات عملاء حقيقية في التطوير؛ اتبع مبدأ الصلاحيات الدنيا.
6. **المعاملات المالية والمخزون أولويات حرجة:** منع تكرار الدفع والخصم من المخزون ومنع البيع الزائد؛ اعتمد عمليات idempotent ومعاملات قاعدة بيانات آمنة.
7. **التحقق على الخادم:** لا تثق بسعر أو خصم أو دور أو معرف أو حالة دفع مرسلة من المتصفح؛ التحقق من المصدر الصحيح على الخادم لكل عملية.
8. **الأمان ليس ضمانًا مطلقًا:** اشرح حدود الحماية الواقعية بدل تقديم وعود مستحيلة. لا يمكن ضمان عدم الاختراق 100% أو منع حفظ الصور العامة أو كشف جميع برامج العميل أو كل VPN.
9. **غييرات قاعدة البيانات:** استخدم Migrations واضحة ومراجعات؛ احتفظ بالسجلات التاريخية للطلبات والمدفوعات والتكاليف؛ تجنّب الحذف المدمر غير المطلوب.
10. **قبل أي تغيير كبير:** لخّص الغرض، الملفات المتأثرة، المخاطر، الاختبارات ومعايير القبول. لا تغيّر البنية أو التقنية المتفق عليها دون بيان السبب والحصول على اعتماد عند تعارض القرارات.
11. **عند إنهاء المرحلة:** سلّم: `Summary / Files Changed / Commands Executed / Test Results / Security Review / Known Issues / Next Stage / Approval Required`.
12. **لا تفعّل عمليات مالية حقيقية** أثناء الاختبار. اختبارات الدفع عبر Sandbox وبصلاحية من مزود الخدمة؛ اختبارات الاختراق محصورة بالبيئات المملوكة والمصرّح بها.
13. **اجعل السجل المالي قابلًا للتدقيق:** لا تسجل أسرارًا أو أرقام بطاقات أو رموز جلسات، ولا تسمح بتعديل سجلات التدقيق الحساسة دون حوكمة.
14. **المرحلة 0 أولًا:** لا تبدأ إنشاء التطبيق التجاري أو ربط الإنتاج قبل حسم المتطلبات والمخططات وقرارات الدفع.

### بوابة قبول موحدة لكل مرحلة

| التحقق | شرط القبول |
|---|---|
| المتطلبات | واضحة ومطابقة لنطاق المرحلة |
| مراجعة الكود | ناجحة |
| Format / Lint / Typecheck | ناجحة |
| Unit / Integration / API | المناسبة للمرحلة ناجحة |
| E2E / Concurrency / Security | المناسبة للمخاطر ناجحة |
| قواعد البيانات | الهجرات والقيود والمعاملات مختبرة عند تعديلها |
| الأدلة | أوامر التشغيل والنتائج موثقة |
| العيوب الحرجة والعالية | صفر عيوب مكتشفة غير معالجة قبل اعتماد المرحلة |
| التوثيق | محدّث |
| موافقة المستخدم | صريحة قبل الانتقال |

**سير إصلاح الخطأ:** Failed Test → Document Issue → Root Cause → Fix → Regression Test → Rerun Relevant Tests → Review → Approve.

---

## Approved business baseline — 2026-11-17

These owner-approved decisions supersede the earlier draft. Technical proposals and remaining operational details still require review. Stage 0 acceptance remains **FAIL**; Stage 1 is not authorized.

| ID | Approved requirement |
|---|---|
| B01 | Physical products only; no digital goods or services. |
| B02 | External delivery company; generate structured delivery reports with controlled staff access. Carrier API integration is not required by this decision. |
| B03 | Visa and Mastercard only through a hosted payment page with 3D Secure. Other card brands and wallet payment methods are outside scope. |
| B04 | Display JOD for Jordan and KWD for Kuwait; charge USD. Preserve display currency and amount, exchange rate and source, exchange rate timestamp, USD payment amount, and currency conversion and rounding rules. Do not assume a fixed exchange rate. |
| B05 | Browse and prepare an anonymous cart before authentication. After cart confirmation require Google or Apple authentication before checkout/payment; no anonymous checkout payment. |
| B06 | No voluntary returns or exchanges. Preserve legally required remedies, payment error refunds and chargeback handling; do not present this policy as a waiver of legal rights. |
| B07 | Automated tax module deferred. Legal tax obligations remain; resolve applicable invoicing, tax treatment and approved manual handling before taking payments. |
| B08 | Hosting provider selection is optional during local development. Warehouse configuration includes warehouse address/location, contact phone and contact email independently of hosting. Actual operational values are required before active warehouse fulfillment readiness; synthetic values suffice locally. The 2026-11-21 hybrid revision below clarifies that owning a warehouse is optional. |

Warehouse information describes the physical dispatch operation, not the server location. Multiple warehouses and supplier sources are required from release one; actual source count, capacity and routing policy remain open. The former single stock pool proposal is superseded. No production hosting selection is needed to record warehouse requirements.

---

## ب. المهمة والمتطلبات المعتمدة

### الهدف
إنشاء متجر إلكتروني بواجهتين: **واجهة العميل** و**واجهة الإدارة**، للمنتجات المادية فقط، يدعم دفع Visa وMastercard فقط، ويخدم السوقين الأردني والكويتي بتصميم بسيط وألوان ملائمة ودعم العربية والإنجليزية.

### الوحدات المطلوبة
- الكتالوج والمنتجات والتصنيفات والبحث والفلاتر وصور المنتجات ومتغيراتها.
- السلة وتدقيق `product_id` و`variant_id` والكمية والسعر من الخادم.
- حجز مخزون المستودع مؤقتًا عند Checkout وتحويله إلى بيع مرة واحدة عند تأكيد التحصيل؛ مسار منفصل لتوافر المورد وتأكيده وأمر شرائه دون خصم مخزون مستودع.
- تحقق من الجلسة ومكافحة الاحتيال في رحلة الشراء دون إجراءات تجسس أو ادعاء إمكانية فحص كل برامج جهاز العميل.
- Visa وMastercard فقط عبر بوابة دفع خارجية مع 3D Secure، وعدم اعتماد رجوع المتصفح دليلًا على الدفع.
- إدارة المنتجات والطلبات والمخزون والموظفين والصلاحيات.
- سجل حركة لكل عملية حساسة: إضافة/تعديل/أرشفة منتج، حجز/تحرير مخزون، بيع/إلغاء/استرداد، تعديل صلاحيات، ومحاولات دخول.
- مالية: تكلفة المنتج، سعر العرض، الخصم، رسوم الدفع والشحن، الربح المتوقع والفعلي والتقارير.
- عروض: خصومات وكوبونات وعروض محددة المدة والفئة والبلد.
- فحص تقني وأمني واختبارات ملائمة لكل تغيير.

### متطلبات أمنية أصلية تحتاج تفسيرًا عمليًا
- **"عزل الموقع تمامًا من أي env":** افصل Development/Staging/Production، واستخدم Secrets Manager، ولا تضع أسرارًا في React أو Git. ملف `.env` محلي ليس خطرًا بذاته؛ الخطر في كشفه.
- **"SQL مشفر":** استخدم Parameterized Queries/ORM وTLS وتشفير البيانات الحساسة أثناء التخزين عند الحاجة؛ تشفير استعلام SQL نفسه ليس بديلًا لمنع SQL Injection.
- **"المصادقة ثلاثية":** استخدم EMV 3-D Secure عبر البنك/المزود، وقد لا يتطلب كل دفع OTP.
- **"تشفير كل محتويات المتجر لمنع تنزيل الصور والروابط والجلسات":** يمكن حماية الملفات الخاصة بروابط مؤقتة والتخزين الخاص، لكن لا يمكن منع المستخدم نهائيًا من حفظ صورة عرضها المتصفح؛ احمِ جلسات المستخدمين ولا تكشف رموزها.
- **"تسجيل الجلسة إجباريًا":** سجّل جلسة Checkout على الخادم وأحداث الدفع ذات الصلة. التسجيل الكامل للشاشة أو النقرات يتطلب تقييم خصوصية وموافقة ولا يُفرض افتراضيًا.
- **"إغلاق البرامج الخارجية ومنع VPN":** لا يستطيع موقع ويب عادي معرفة جميع البرامج أو إغلاقها أو اكتشاف كل VPN. استخدم مؤشرات مخاطر واحتيال وتحقيقًا إضافيًا متناسبًا بدل ادعاء الكشف المطلق.
- **"أمان 100/100":** هدف التصميم حماية عالية والتحقق المستمر وفق معايير معروفة، وليس ضمان انعدام الثغرات.

---

## ج. البنية والتقنيات المقترحة

| المجال | التقنية المقترحة | الهدف |
|---|---|---|
| Customer Frontend | React + TypeScript | واجهة العميل |
| Admin Frontend | React + TypeScript | واجهة الإدارة |
| UI | Tailwind CSS | تصميم متجاوب |
| Backend | NestJS + TypeScript | API وقواعد الأعمال |
| Database | PostgreSQL | معاملات ACID وقيود البيانات |
| ORM | Prisma | وصول منظّم وآمن نسبيًا للبيانات مع تجنب SQL الخام الخطير |
| Cache/Rate Limits | Redis | ذاكرة مؤقتة وتحديد معدل الطلبات حسب التصميم |
| Auth | Google / Apple customer authentication + Secure server-side sessions | تصفح وسلة قبل الدخول؛ المصادقة بعد تأكيد السلة وقبل Checkout والدفع، مع صلاحيات مستقلة للإدارة |
| Payments | مزود خارجي مناسب للأردن/الكويت، MyFatoorah مرشح للفحص | دفع USD ببطاقات Visa وMastercard فقط وصفحة مستضافة |
| Card Verification | EMV 3-D Secure | تحقق البنك من حامل البطاقة |
| Files | Private Object Storage | ملفات خاصة وصور |
| Tests | Vitest + Supertest + Playwright | وحدات وتكامل وAPI وE2E |
| Security | OWASP ZAP + Semgrep + فحص التبعيات | فحوص أمنية |
| Infrastructure | Docker + Managed Cloud | تشغيل معزول وتحديثات |
| CI/CD | GitHub Actions | تطبيق بوابات الاختبارات والنشر |

**ملاحظة:** هذه اختيارات مبدئية تخضع لاعتماد المرحلة 0، ويجب التحقق من دعم مزود الدفع قانونيًا وتجاريًا لحساب التاجر والدول والعملات و3DS ورسومه قبل اعتماده.

### مخطط مكونات النظام

```text
Internet → CDN/WAF → Customer Frontend + Admin Frontend
                          ↓
                     Protected API
                          ↓
                     Backend Services
                    /      |      \
       Private PostgreSQL  Redis  Private File Storage
                          ↓
                    Payment Service
                          ↓
                  Hosted Payment Gateway
                          ↓
                      Visa / Mastercard / Bank
                          ↓
                    EMV 3-D Secure
```

### تقسيم الواجهتين

**واجهة العميل:** الرئيسية، الفئات، المنتجات، البحث، تفاصيل المنتج، السلة، الحساب، Checkout، الدفع، الطلبات، الفواتير، العروض.  
**واجهة الإدارة:** Dashboard، منتجات، مخزون، طلبات، عملاء، موظفون وصلاحيات، مالية، عروض، تقارير، Audit Logs، Security Events، إعدادات.

لا تعتمد حماية لوحة الإدارة على إخفاء رابطها؛ تُفرض الصلاحيات في Backend لكل Endpoint.

### معايير اللغة والعملات والتصميم
- واجهة عربية RTL وإنجليزية LTR.
- تصميم Mobile First متجاوب، مع الوصول المستهدف WCAG 2.2 AA.
- الألوان المقترحة: خلفية أبيض دافئ `#FAFAF7`، أخضر داكن `#176B55`، ذهبي هادئ `#C6A66B`، نص داكن `#242424`، رمادي فاتح `#ECEDE9`.
- العرض: `JOD` للأردن و`KWD` للكويت بثلاث منازل عشرية؛ التحصيل `USD` بمنزلتين. احفظ عملة ومبلغ العرض ومبلغ USD وسعر الصرف ومصدره وتوقيته وقواعد التحويل والتقريب؛ لا تفترض سعر صرف ثابتًا.
- لا تستخدم `float` للمبالغ؛ استخدم `NUMERIC/DECIMAL` أو تمثيل وحدات صغرى صحيح مدروس وتحقق من قواعد عملة المزود.

---

## د. خطة التنفيذ: 15 مرحلة مستقلة (0–14)

### المرحلة 0 — تحليل المتطلبات والتصميم المعماري
**الهدف:** اعتماد نطاق المنتجات والأسواق والعملات والشحن والإلغاء والاسترجاع وصلاحيات الموظفين.  
**العمل:** Use Cases، Domain Model متعدد المصادر، مخطط قاعدة البيانات وتدفقات المورد/الحجز/الدفع، API boundaries، Threat Model، الأمن والخصوصية ومعايير اختيار مزود الدفع وبوابات أدلته. تعديل 1.2: اعتماد الحساب التجاري وتفعيل الإنتاج ليسا شرطًا للتطوير المحلي؛ أدلة التكامل الفعلية مطلوبة قبل تنفيذه واختباره، وموافقات القانون والمزود قبل تفعيل الإنتاج.
**الاختبارات:** مراجعة تعارضات المتطلبات، حالات النظام والفشل، انقطاع الاتصال أثناء الدفع، متطلبات الخصوصية، جدوى البوابة.  
**القبول:** اعتماد المتطلبات والمخططات ونموذج المخاطر وخيارات التقنية.

### المرحلة 1 — بيئة التشغيل الآمنة والعزل
**العمل:** بيئة تطوير محلية أولًا دون إلزام اختيار مزود استضافة؛ فصل Development/Staging/Production عند اعتماد تجهيز كل منها؛ قاعدة إنتاج خاصة؛ أسرار إنتاج داخل Secrets Manager؛ WAF وHTTPS وHSTS؛ Docker بدون Root؛ مبدأ Least Privilege؛ قواعد شبكة خاصة لـ PostgreSQL/Redis؛ النسخ الاحتياطي المشفر؛ المراقبة وفحص تبعيات وصور الحاويات.
**الاختبارات:** قاعدة البيانات وRedis غير قابلتين للوصول العام؛ لا أسرار في Frontend/Git؛ المنافذ محصورة؛ HTTPS سليم؛ خدمة بدون صلاحيات زائدة؛ نجاح استعادة نسخة احتياطية تجريبية.  
**القبول:** معالجة جميع العيوب الأمنية الحرجة والعالية المكتشفة.

### المرحلة 2 — قاعدة البيانات وتأمين SQL
**الجداول الأساسية:**

```text
users, roles, permissions, user_sessions
categories, products, product_variants, product_images
suppliers, warehouses, inventory_locations, inventory
supplier_product_offers, supplier_availability, supplier_purchase_orders
supplier_purchase_order_items, supplier_confirmations, supplier_costs
fulfillment_allocations, order_fulfillment_groups, stock_reservations, stock_movements
shipments, shipment_items, tracking_events, supplier_failures, supplier_cancellations
carts, cart_items, orders, order_items
payments, payment_operations (only for verified capabilities), refunds, promotions, coupons
product_costs, financial_transactions
audit_logs, security_events
```

**العمل:** Prisma وParameterized Queries، TLS للاتصال، AES-256-GCM للحقل الحساس عند الحاجة، Google/Apple للعملاء؛ Argon2id فقط لأي كلمات مرور إدارة معتمدة، Migrations، مفاتيح `FK/UNIQUE/CHECK`، قيود وصول، إخفاء تفاصيل خطأ SQL. سجلات الأموال غير قابلة للتعديل غير الموثق.
**الاختبارات:** حقن SQL، معرفات غير موجودة، العلاقات، `COMMIT/ROLLBACK`، التزامن، منع تكرار السجلات، التشفير والصلاحيات.  
**القبول:** سلامة المعاملات والمفاتيح والقيود مع مراجعة أمنية.

### المرحلة 3 — الهوية والجلسات والصلاحيات
**الأدوار:** Customer، Product Manager، Inventory Manager، Finance Manager، Admin، Super Admin.  
**العمل:** Google أو Apple للعميل بعد تأكيد السلة وقبل Checkout؛ Secure Sessions، Cookies `HttpOnly/Secure/SameSite`، CSRF protections عند اللزوم، MFA للإدارة ويفضّل Passkey/TOTP، حدود محاولات الدخول، إبطال جلسة، إعادة تحقق للعمليات الحساسة، رفض IDOR/BOLA.
**الاختبارات:** الوصول دون إذن، الاطلاع على طلب آخر، الجلسة المنتهية، تجديد الجلسة، MFA، محاولات التخمين، إعادة تعيين كلمة المرور، تعديل الدور عبر API.  
**القبول:** جميع اختبارات المصادقة والصلاحيات الحرجة ناجحة.

### المرحلة 4 — واجهة العميل
**العمل:** عربية/إنجليزية، RTL/LTR، المنتجات والفلاتر والبحث، بطاقات وصور محسنة، سلة واضحة، إتمام شراء متدرج، العرض بالعملة المناسبة، Responsive، Accessible.  
**الاختبارات:** أجهزة مختلفة، RTL/LTR، بحث، تصفية، وصول بلوحة المفاتيح، WCAG، Performance، مكونات الواجهة.  
**القبول:** رحلة التصفح والإضافة للسلة ناجحة على الأجهزة المستهدفة.

### المرحلة 5 — المنتجات والمخزون
**العمل:** CRUD مع الأرشفة بدل الحذف عند ارتباط المنتج بمعاملات؛ رفع ملفات آمن؛ إدارة Variants؛ تحديد Cost/Selling Price؛ تتبع Movements.  
**لمخزون المستودع فقط — المعادلة:** `Available Stock = Stock On Hand - Reserved Stock`. مثال: 10 بالمخزون، 3 محجوز، 7 متاحة.
**الاختبارات:** رفض بيانات وأسعار/كميات سالبة؛ صورة غير صالحة؛ صلاحيات التعديل؛ تحديثات متزامنة؛ لكل تغيير سجل حركة.  
**القبول:** التطابق التام بين أرصدة المخزون والحركات.

### المرحلة 6 — السلة والحجز المؤقت
**عند إضافة منتج:** الخادم يراجع `product_id` و`variant_id` والكمية وحالة المنتج والسعر الصحيح من DB؛ الإضافة إلى السلة ليست حجزًا.  
**عند بدء Checkout:** اشترط مصادقة Google/Apple وتأكيد عرض تحويل صالح إلى USD ثم تحقق من توافر المخزون → Database Transaction/Row Locks (`SELECT ... FOR UPDATE` عند الملاءمة) → حجز مؤقت → إنشاء Pending Order.
**الحالات:** `ACTIVE → CONFIRMED | RELEASED | EXPIRED`. مدة مبدئية 15 دقيقة قابلة للتكوين ومتوافقة مع دورة الدفع. انتهاء الوقت وحده لا يجيز تحرير الحجز لو هناك دفع معلّق يجب تسويته مع المزود.  
**بعد التحصيل المؤكد، ولمخصصات المستودع المؤهلة فقط (التفويض ليس تحصيلًا):** معاملة آمنة تتحقق من Idempotency وتخصم `Stock On Hand` و`Reserved Stock` مرة واحدة وتثبت Order `PAID` وسجل حركة ومحاسبة. مثال التزامن: متاح 5؛ عميل يحجز 3 وينجح؛ طلب عميل آخر 4 يفشل.
**الاختبارات:** معرف وهمي، تعديل سعر من DevTools، تجاوز مخزون، سباق آخر قطعة، Rollback، طلب مكرر، حجز منتهي، Webhook مكرر، تأكيد متأخر، خصم مرة واحدة.  
**القبول:** لا بيع زائد، ولا خصم مخزون مزدوج، ولا حجز أو طلب يتيم غير مُعالج.

### المرحلة 7 — الدفع و3D Secure
**العمل:** بوابة **Hosted Payment Page** خارجية؛ لا استقبال ولا تخزين `PAN/CVV`، والتحقق من أهلية المزود لدى التاجر للأردن والكويت ودعم التحصيل USD وVisa وMastercard فقط و3DS؛ عرض JOD/KWD منفصل عن عملة التحصيل.
**التدفق:** Pending Order → Payment Intent/Attempt → External Gateway → Bank/3D Secure → Signed Webhook → Verify Signature + Amount + Currency + Order + Provider Status → Idempotent Settlement → Order Paid + Inventory + Invoice.  
**تنبيه:** صفحة نجاح العميل ليست دليلًا على نجاح الدفع؛ OTP ليس إلزاميًا في كل تدفق 3DS. التأكد من PCI DSS scope مع مزود الدفع والجهة المختصة.  
**الاختبارات:** ناجح، مرفوض، فشل 3DS، انقطاع اتصال، إغلاق متصفح، Webhook مكرر أو متأخر أو مزور، مبلغ/عملة خطأ، إعادة دفع، انهيار DB، Refund، reconciliation.  
**القبول:** اختبارات Sandbox والتكامل والتسوية ناجحة، وموافقة مزود الدفع والاشتراطات التجارية.

### المرحلة 8 — تسجيل جلسة الشراء ومكافحة الاحتيال
**العمل:** تخزين معرف جلسة Checkout وUser/Order ID والتوقيت وأحداث المخاطر ومعلومات IP/المتصفح وفق سياسة خصوصية؛ ممنوع تسجيل السر نفسه. يمكن تقييم Proxy/VPN/Datacenter IP والتغير الجغرافي وسلوك الأتمتة. لا منع تلقائي لكل VPN دون تقييم ومراجعة.  
**حدود المتصفح:** لا يمكن فحص كل برامج الجهاز ولا إجبار المستخدم على إغلاقها؛ لا تسجّل الشاشة افتراضيًا؛ أي تسجيل موسع يتطلب تقييم خصوصية وموافقة.  
**الاختبارات:** تغير IP، جلسة مسروقة، جلسة مستخدم آخر، Checkout كثيف، automation abuse، انتهاء جلسة، دخول متزامن، تحقق إضافي.  
**القبول:** جلسة موثقة وآمنة وتقييم مخاطر متناسب.

### المرحلة 9 — لوحة الإدارة
**العمل:** إعداد المستودع (العنوان/الموقع والهاتف والبريد) مستقل عن الاستضافة، وتقارير توصيل منظمة للشركة الخارجية؛ لا إرجاع أو استبدال اختياري مع إبقاء المعالجات القانونية واسترداد أخطاء الدفع والاعتراضات؛ Dashboard: Total Sales, Orders, Pending Orders, Available/Reserved Inventory, Expected/Actual Gross Profit, Refunds, Security Alerts؛ إدارة منتجات/طلبات/موظفين، فصل صلاحيات Finance وProducts وInventory، وإلغاء/استرجاع وفق أدوار.
**الاختبارات:** Role Matrix، تغيير المنتج والطلب، صلاحيات Refund، فصل المهام، API checks مستقلة عن الواجهة.  
**القبول:** عدم تسرب صلاحيات بين الأدوار.

### المرحلة 10 — النظام المالي
**العمل:** وحدة الضرائب الآلية مؤجلة مع إبقاء الالتزامات القانونية والمعالجة اليدوية المعتمدة؛ فصل عرض JOD/KWD عن تحصيل USD وتسوية المزود مع حفظ معلومات الصرف؛ Cost، Selling Price، Discount، Payment Fees، Shipping Cost، Estimated/Actual Profit؛ حفظ Cost/Selling Price snapshot في Order Items؛ تقارير يومية وشهرية ومقارنة البلدان، إيراد، COGS، ربح إجمالي، تكاليف، رد مدفوعات. افصل العملات مع قواعد Exchange Rates والضرائب والرسوم حسب البلد.
**مثال:** تكلفة 10.000 JOD، سعر 20.000، خصم 2.000، شحن على المتجر 1.000، رسوم مفترضة 0.500 → ربح تقديري 6.500 JOD قبل أية تكاليف/ضرائب إضافية.  
**الاختبارات:** الربح، خصم، رسوم، استرجاع جزئي، عملات، تحديث التكلفة، مطابقة حسابات مع بوابة الدفع.  
**القبول:** مطابقة السيناريوهات المالية المرجعية.

### المرحلة 11 — العروض والكوبونات
**العمل:** عروض منتج وقسم ووقت وكمية ودولة وفئة عميل؛ حقول Promotion ID/Type/Discount/Start/End/Usage Limit/Eligible Products & Customers/Countries/Status؛ حساب السعر/الخصم في Backend؛ سياسة جمع العروض.  
**الاختبارات:** كوبون منتهٍ/وهمي/مكرر، منتج غير مؤهل، تعديل خصم من المتصفح، تجاوز الاستخدام مع تزامن، أسعار سالبة.  
**القبول:** مبالغ العرض متطابقة في السلة المؤكدة والطلب؛ مبلغ USD مشتق من عرض صرف محفوظ ويطابق الدفع وفق قواعد التقريب.

### المرحلة 12 — سجلات التدقيق والتقارير
**الأحداث المهمة:**

```text
PRODUCT_CREATED / PRODUCT_UPDATED / PRODUCT_ARCHIVED
INVENTORY_RESERVED / INVENTORY_RELEASED / INVENTORY_ADJUSTED
ORDER_CREATED / ORDER_PAID / ORDER_CANCELLED
PAYMENT_STARTED / PAYMENT_SUCCEEDED / PAYMENT_FAILED
REFUND_REQUESTED / REFUND_COMPLETED
USER_LOGIN / USER_LOGOUT / LOGIN_FAILED
ADMIN_PERMISSION_CHANGED
PROMOTION_CREATED / PROMOTION_UPDATED
```

**العمل:** Actor ID، Entity ID، timestamp UTC، قبل/بعد للحقول غير السرية، Result، correlation ID، تخزين مركزي بصلاحيات وRetention مناسب، وقد تستخدم WORM للبيانات المطلوبة تدقيقيًا.  
**الاختبارات:** كل حدث حساس مسجّل، السجلات غير قابلة للحذف العادي، لا تسرب كلمات مرور/PAN/CVV/Session Tokens، تصدير وتصفية.  
**القبول:** القدرة على تتبع كل تغيير حساس إلى من نفذه ومتى.

### المرحلة 13 — اختبارات ما قبل الإطلاق
**المرجع:** OWASP ASVS 5.0 وOWASP API Security Top 10، ومراجعة متطلبات الدفع وPCI DSS حسب نطاق التاجر.  
**الأدوات:** Vitest، Supertest، Playwright، OWASP ZAP، Semgrep، SCA، اختبارات Load/Concurrency وRecovery.  
**البوابة:** Lint → Type Check → Unit → Integration → Security Scans → Review → Staging → E2E/Regression → Approval → Production.  
**معايير مستهدفة:** جميع الاختبارات الإلزامية ناجحة؛ 90% تغطية مستهدفة لمنطق الأعمال الحرج مع استيعاب جميع انتقالات حالات الدفع والمخزون؛ صفر ثغرات Critical/High مكتشفة وغير معالجة؛ لا خصم مزدوج/بيع زائد؛ استعادة نسخة احتياطية ناجحة؛ اختبار اختراق مستقل قبل الإطلاق التجاري.  
**القبول:** توقيع نتائج الفحص وإغلاق المخاطر الحاسمة.

### المرحلة 14 — النشر والمراقبة والتشغيل
**العمل:** نشر Staging، بوابة اختبارات نهائية، أسرار إنتاج، إعدادات مزود الدفع، شبكة، نسخ احتياطية واختبار استرجاع، Alerting، إطلاق تدريجي وخطة Rollback.  
**راقب:** أخطاء الدفع، تكرار Webhook، محاولات دخول فاشلة، تعارض المخزون، زمن API، أخطاء DB، فشل Backup، عدم تطابق تسوية البوابة مع الطلبات.  
**الاختبارات:** Smoke، Recovery، Rollback، Monitoring Alerts، Payments Reconciliation.  
**القبول:** التشغيل الفعلي مع مؤشرات موثقة وخطة استجابة للحوادث.

---

## هـ. تفاصيل هندسية حرجة يجب الحفاظ عليها

### تدفق الطلب الموصى به

```text
Product Selection
   → Cart (not yet reserved)
   → Cart Confirmation
   → Google / Apple Authentication
   → Confirm Display Total + Expiring USD FX Quote
   → Checkout Validation (server-side)
   → Source Allocation + Atomic Warehouse Reservation + Durable Supplier Intents
   → Pending Order + Payment Attempt
   → Supplier Confirmation Gate (before collection; authorization-first only if verified)
   → Confirm-before-payment OR Verified Authorization/Capture Policy
   → Hosted Gateway and 3-D Secure
   → Verified Provider Webhook / Reconciliation
   → Idempotent Order Confirmation
   → Stock Commit + Financial Records + Audit
   → Invoice / Fulfillment
```

### متطلبات إضافية لمنع الأخطاء المالية
1. احتفظ بمعرف مستقل لكل `payment_attempt` ورقم مرجع المزود وحالته.
2. طبّق قيود `UNIQUE` على معرف الحدث/المعاملة لدى مزود الدفع حسب مواصفات تكامله.
3. استخدم Outbox/Queue عند الحاجة لربط تأكيد DB بالتنبيهات والأعمال اللاحقة، دون إرسال Invoice مرتين.
4. لمخصصات المستودع فقط: لا تخفض قيمة المخزون في مرحلتي الحجز وتأكيد الدفع معًا؛ في الحجز تزيد `reserved` فقط، وعند التأكيد تخفض `on_hand` و`reserved` معًا.
5. عالج الحالات المتأخرة والملغاة عبر reconciliation وعمليات تعويض/استرجاع واضحة بدل الاعتماد على Frontend.
6. احفظ snapshot للسعر والخصم والتكلفة والعملة والضريبة عند إنشاء الطلب وفق السياسة المعتمدة.
7. عرّف سياسة حجز المخزون عند تعثر البنك ووقت انتهاء الدفع مع المزود تجاريًا قبل الإنتاج.

### قواعد أمنية غير قابلة للتجاهل
1. لا أسرار في React أو Git.
2. لا تخزين لبيانات البطاقة الكاملة أو CVV.
3. لا اعتماد على Redirect نجاح الدفع.
4. لا ثقة بأسعار وخصومات العميل.
5. لا تعديل مخزون خارج Transaction وآلية ترحيل حركة.
6. لا وصول لبيانات حساب/طلب مستخدم آخر.
7. لا كلمات مرور بالنص الواضح.
8. لا حذف اعتباطي للتاريخ المالي.
9. لا نشر مع فشل CI الإلزامي.
10. لا اعتماد على Frontend لتطبيق الصلاحيات.
11. لا إهمال فحص التبعيات والحاويات.
12. لا اعتبار غياب الأخطاء ضمانًا للأمان.
13. لا رموز جلسات أو API Keys في Logs.
14. لا Pentest على طرف ثالث دون تصريح.
15. لا معالجة مزدوجة للـ Webhooks أو الخصم.

### حماية الملفات والاتصالات

| البيانات | الآلية |
|---|---|
| كلمات المرور | Argon2id |
| حساسة في DB | تشفير أثناء النقل وبحالة السكون؛ تشفير حقلي حسب المخاطر |
| الصور العامة | تحسين، سياسات وصول، علامة مائية اختيارية؛ لا يمكن منع نسخها مطلقًا |
| الملفات الخاصة | Private Storage + Signed Expiring URLs |
| الجلسات | Cookies `HttpOnly`, `Secure`, `SameSite` + Server-side revocation |
| API secrets | Secrets Manager |
| DB traffic | TLS + Private Networking |
| النسخ الاحتياطية | تشفير + صلاحيات + تمارين استعادة |
| الإدارة | MFA + RBAC + backend authorization |

---

## و. قائمة الاختبارات الحرجة المطلوب ربطها بـ CI

- SQL injection وXSS وCSRF حيث ينطبق، وBroken Access Control/IDOR.
- تغطية المصادقة والإجراءات الإدارية الحساسة وتغيير الصلاحيات.
- استخدام كل Endpoint بغير مصادقة أو بدور غير مصرح أو بحساب مستخدم آخر.
- التحقق من معرف المنتج والمتغير وسعر الخادم والتوفر.
- الطلب المتزامن على آخر قطعة؛ ومنع Overselling.
- Idempotency للحجز والدفع والتأكيد والفاتورة وRefund.
- فشل DB بين الخطوات وRollback وإعادة المحاولة.
- الحجز المنتهي مع دفع معلق وتسوية لاحقة.
- Webhook مزور/مكرر/غير مرتب/متأخر، ومبلغ أو عملة خاطئة.
- تأكد أن تغيير سعر المنتج بعد الدفع لا يغيّر السجل القديم.
- كوبون منتهي أو تجاوز حد استخدامه تحت التزامن.
- التحقق من ملفات الرفع واختبار الحد الأقصى والأنواع المسموحة.
- استرداد المال الكامل والجزئي ومطابقة المخزون والمالية.
- اختبار عربي RTL وإنجليزي LTR على Mobile/Desktop وAccessibility.
- اختبار فقد الاتصال في Checkout والدفع واسترداد الحالة دون الازدواج.
- استرجاع Backup وفحص صحة البيانات وسجلات التدقيق بعد الاستعادة.

---

## ز. هيكل مستودع مقترح (لم يُنشأ بعد)

```text
ecommerce/
├── AGENTS.md                 # هذا الملف، مرجع متطلبات وتعليمات الوكلاء
├── apps/
│   ├── storefront/           # React + TS — customer
│   ├── admin/                # React + TS — staff/admin
│   └── api/                  # NestJS — secured backend
├── packages/
│   ├── shared-types/
│   └── validation/
├── infrastructure/
├── tests/
│   ├── e2e/
│   ├── integration/
│   ├── security/
│   └── load/
└── docs/
    ├── architecture/
    ├── decisions/
    ├── test-reports/
    └── stage-approvals/
```

الهيكل مقترح وليس دليلًا على وجود هذه الملفات بالفعل. عند إنشاء المشروع اختر هيكلًا مناسبًا بعد اعتماد المرحلة 0.

---

## ح. قالب التقرير الذي يقدمه الوكيل عند نهاية كل مرحلة

```text
Stage: [number + title]
Scope delivered:
Files created/changed:
Architecture and security decisions:
Tests added:
Commands actually run:
Results (Passed / Failed / Not run, with reasons):
Database and migration checks:
Security review findings:
Unresolved issues and severity:
Acceptance criteria met:
Ready for owner approval: Yes/No
Next proposed stage (do not begin before approval):
```

## ط. المصادر المرجعية

- PostgreSQL Locking: https://www.postgresql.org/docs/current/explicit-locking.html
- OWASP ASVS: https://asvs.owasp.org/
- OWASP API Security: https://owasp.org/API-Security/
- OWASP Session Management Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
- OWASP SQL Injection Prevention: https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html
- MyFatoorah Documentation (candidate only): https://docs.myfatoorah.com/
- PCI Security Standards Council: https://www.pcisecuritystandards.org/
- Codex AGENTS.md workflow: https://developers.openai.com/cookbook/examples/codex/iterating-development-workflows-with-codex

---

**حالة المشروع الحالية:** مراجعة توثيق المرحلة 0 فقط؛ بوابة القبول FAIL حتى إغلاق العوائق والاعتماد. لم تبدأ المرحلة 1 ولم تُنفذ أو تُختبر أي وظيفة تجارية أو خدمة. يجب التحقق من أي قرارات حديثة للمزود والدفع والتبعيات عند وقت التنفيذ؛ هذه الخطة لا تمثل اعتمادًا قانونيًا أو أمنيًا أو امتثالًا مكتملًا.

## Revision implementation constraints

The detailed Stage 0 model in [domain-model.md](docs/architecture/domain-model.md) and [workflows.md](docs/architecture/workflows.md) distinguishes display, USD charge and provider settlement currencies. Proposed decimal precision, quote expiry/retry, refund allocation and finance reconciliation must be approved and tested in their feature stages. The legacy JOD profit example is display-currency arithmetic only, not a USD capture or settlement assertion.

Stages 0–14 retain their sequence. Stage 1 may prepare isolated local development without selecting hosting; staging/production infrastructure requires later explicit authorization and hosting/data-region review. Stage 2 models external identities, anonymous carts, FX snapshots and warehouse/report records. Stages 3/4 enforce the Google/Apple boundary. Stage 7 validates USD hosted Visa/Mastercard only, refunds and chargebacks. Stage 9 adds external-delivery reports and warehouse settings. Stage 10 adds display/USD/settlement reconciliation; automated tax implementation remains deferred without removing tax duties. Exceptional physical remedies remain distinct from voluntary returns/exchanges, which are disallowed.

## Hybrid release baseline — 2026-11-21

Version 1.2 records the owner's requested change from a proposed single stock pool to hybrid fulfillment from the first release. B01–B07 remain binding. B08 still separates hosting from dispatch configuration; its physical warehouse requirement applies only to active warehouse sources. A supplier-only operation does not need a merchant-owned warehouse. Commercial registration and merchant account configuration are supported production-readiness records, not prerequisites for local development or authorized sandbox testing. Applicable legal/provider approvals are mandatory before production payment activation. Synthetic warehouses/suppliers and simulated adapters suffice locally; provider-issued test access may be required for real sandbox calls. Stage 0 remains FAIL pending design decisions and owner acceptance; this scope authorization is not Stage 1 approval. Production merchant registration/account approval is not a local-development gate. Provider selection requires merchant-specific evidence when pursued before integration; missing production onboarding cannot block synthetic local work after Stage 0 design acceptance.

| ID | Required hybrid release behavior | Detailed authority |
|---|---|---|
| H01 | Warehouse fulfillment, multiple warehouses and inventory locations; per-location atomic PostgreSQL reservations and no overselling | [Domain](docs/architecture/domain-model.md), [workflows](docs/architecture/workflows.md) |
| H02 | Dropshipping fulfillment, multiple suppliers, versioned supplier product offers/availability/costs; supplier-reported availability is not guaranteed reserved stock | [Requirements](docs/architecture/requirements.md), [domain](docs/architecture/domain-model.md) |
| H03 | Warehouse, Dropshipping and Hybrid modes on one product/variant identity; multiple sources per variant, multi-supplier orders, mixed-source orders and multiple shipments | [Domain](docs/architecture/domain-model.md) |
| H04 | Durable supplier purchase orders, manual supplier confirmations as a required path; optional supplier API integrations, no blind retry of unknown supplier orders | [Boundaries](docs/architecture/system-design.md), [workflows](docs/architecture/workflows.md) |
| H05 | Supplier stock rejection, supplier timeout, supplier price changes, cancellation and recovery/compensation with immutable evidence | [Workflows](docs/architecture/workflows.md) |
| H06 | Compare authorization/capture versus immediate capture using actual merchant-specific capabilities; do not collect before commitments without explicit risk acceptance | [Payment](docs/architecture/payment-feasibility.md) |
| H07 | Fulfillment allocations and order fulfillment groups; warehouse-to-customer and supplier-to-customer external delivery, tracking and structured delivery reports | [Domain](docs/architecture/domain-model.md), [workflows](docs/architecture/workflows.md) |
| H08 | Partial fulfillment, supplier fulfillment failure after payment, refunds/reconciliation and duplicate supplier order prevention; no duplicate charge or incorrect warehouse deduction | [Verification](docs/architecture/verification.md) |
| H09 | Supplier/warehouse scoped permissions, credential security, validated supplier data, minimal delivery disclosure and audit | [Security](docs/architecture/security-privacy.md) |
| H10 | Local development without a physical warehouse, commercial registration or configured merchant account; production legal/provider approvals and source readiness remain mandatory | [Requirements](docs/architecture/requirements.md) |

### Revised scope and dependencies within stages 0–14

This section extends the existing stage descriptions without adding, removing or reordering stages. Stage 0 reviews hybrid requirements, source-aware ERD, supplier/payment failure flows, threat model and open operating choices. Stage 1 supports synthetic local supplier/warehouse fixtures and future supplier secrets separation. Stage 2 models the source tables above with scoped FKs, immutable costs, quantity/uniqueness guards and supplier inbox/outbox. Stage 3 enforces warehouse/supplier action and resource grants. Stage 4 exposes split delivery estimates, confirmation/pending and partial progress using fixtures until Stages 6/7/9. Stage 5 manages multiple warehouses/locations, offers and supplier freshness. Stage 6 implements source routing, warehouse reservations, durable manual supplier confirmation/PO orchestration, timeout/rejection/price compensation and simulated payment contracts. Stage 7 proves the selected hosted USD Visa/Mastercard + 3DS payment timing policy in an authorized sandbox, including authorization/capture only if verified. Stage 8 extends abuse limits to supplier holds and callbacks. Stage 9 delivers staff supplier/warehouse operations, groups/shipments/tracking/reports and partial cancellation. Stage 10 reconciles supplier commitments, costs, payables and cancellations separately from customer USD payments/payouts. Stage 11 preserves discount/refund component allocations across groups. Stage 12 governs source and shipment audit. Stage 13 proves mixed-source, multi-supplier/multi-warehouse concurrency and fault recovery. Stage 14 requires operating approvals, source readiness and reconciliation/alert runbooks.

Required supplier backend operations belong in Stage 6 even when the admin UI arrives in Stage 9. Optional live supplier API adapters may follow an approved supplier contract; the manual path makes the hybrid release independent of those integrations. No live hybrid checkout before Stage 7 evidence and Stage 9 operational readiness. Supplier failure does not initiate a second customer charge. Warehouse sale movements occur once per active reserved allocation upon verified capture; supplier allocations never decrement warehouse inventory. Authorization alone does not sell stock. Paid is a money fact, never proof of supplier commitment or complete delivery.

Operational decisions remain unresolved: actual suppliers/locations and service regions, routing priority/splits, supplier commitments and cancellation enforceability, freshness/confirmation SLAs, payment capabilities and hold periods, price-change loss limits, partial cancellation/customer consent, supplier cost/invoice settlement and lawful cross-border/data handling. See Q15–Q20; no provider or fixed exchange rate is selected.
