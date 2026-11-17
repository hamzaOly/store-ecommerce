# AGENTS.md — تعليمات وكيل البرمجة لمشروع المتجر الإلكتروني

**المصدر الأساسي للمتطلبات والتفاصيل التقنية والاختبارات:** `ECOMMERCE_MASTER_REFERENCE.md` في جذر المشروع. افتح القسم ذي الصلة عند تنفيذ أي ميزة؛ راجع كامل خطة المراحل عند التخطيط للمرحلة المقبلة أو تغيير معمارية المشروع.

## تعريف المشروع
متجر إلكتروني يستهدف الأردن والكويت، بواجهتي عميل وإدارة، دعم العربية/الإنجليزية، منتجات مادية فقط، Visa وMastercard فقط عبر صفحة دفع مستضافة مع 3D Secure، إدارة منتجات وسلة وحجز مخزون وطلبات ومدفوعات واسترجاع ومالية وعروض وسجلات تدقيق. التقنية المقترحة مبدئيًا: React/TypeScript، NestJS/TypeScript، PostgreSQL/Prisma، Redis، Docker، CI/CD.

## قواعد التنفيذ الإلزامية
1. **اعمل مرحلةً بمرحلة** وفق المراحل 0–14 في المرجع. لا تبدأ المرحلة التالية قبل عرض تقرير اختبارات المرحلة الحالية والحصول على موافقة صاحب المشروع.
2. **قبل تنفيذ أي تغيير جوهري** صف نطاقه، القرارات الهندسية، المخاطر والاختبارات المقترحة. لا تغيّر الاتفاقيات السابقة دون سبب موثق.
3. **اكتب اختبارات لكل تغيير** بحسب طبيعته: Unit وIntegration وAPI وE2E وSecurity وConcurrency؛ اختبر النجاح والفشل والحالات الحدية.
4. **شغّل الاختبارات فعليًا** واعرض أوامر التنفيذ والنتائج. لا تدّعِ نجاحًا لا يثبته تشغيل حقيقي، ولا تخفِ اختبارات فاشلة أو غير مشغّلة.
5. **أمان افتراضي:** أسرار الخادم في Secrets Manager وليس React/Git، صلاحيات دنيا، تشفير النقل، مكوّنات الإنتاج معزولة عن التطوير، وفحص التبعيات.
6. **تأكيد الدفع لا يأتي من المتصفح:** تحقق من Webhook موقّع وحالة الدفع مع المزود والمبلغ والعملة ورقم الطلب، وطبّق Idempotency. لا تتعامل مع أرقام البطاقات أو CVV.
7. **منع البيع الزائد والخصم المزدوج:** السلة ليست حجزًا؛ الحجز المؤقت يبدأ عند Checkout، ويُنفّذ بمعاملة آمنة، ويُخصم المخزون الفعلي مرة واحدة عند تأكيد الدفع.
8. **تحقق كل الصلاحيات والبيانات على Backend:** تجاهل سعر أو خصم أو دور أو حالة دفع مصدرها العميل؛ امنع IDOR/BOLA.
9. **لا تحذف التاريخ المالي اعتباطيًا:** استخدم الأرشفة والتدقيق، وسجّل الحركات دون كلمات مرور أو رموز جلسات أو بيانات بطاقات.
10. **لا تدّعِ أمانًا مطلقًا:** لا يوجد ضمان 100%؛ لا يمكن منع حفظ صورة عامة نهائيًا أو كشف جميع VPN/برامج العميل من موقع ويب.
11. **لا تستخدم بيانات دفع حقيقية في الاختبارات؛** اختبر بوابة الدفع في Sandbox، وأجرِ فحوص اختراق فقط ضمن بيئات مصرّح بها.
12. **قبل الانتقال لمرحلة جديدة:** تأكد من نجاح Lint/Typecheck والاختبارات المناسبة والمراجعة الأمنية، ومعالجة الثغرات Critical/High المكتشفة، وتحديث التوثيق والحصول على موافقة.

## تقرير نهاية كل مرحلة
```text
Stage:
Work completed:
Files changed:
Tests added:
Commands executed:
Results (Passed/Failed/Not run):
Security review and risks:
Database/migrations checked:
Known issues:
Acceptance gate: Pass/Fail
Approval required before next stage:
```

## أول إجراء
ابدأ **بالمرحلة 0 — تحليل المتطلبات والتصميم المعماري** ما لم يكن صاحب المشروع قد وافق صراحة على مرحلة أخرى. اقرأ قسم المرحلة من `ECOMMERCE_MASTER_REFERENCE.md`، وحدد مخرجات التخطيط ومعايير قبولها. لا تبدأ ربط بوابة دفع حقيقية أو نشر إنتاج دون اعتماد المتطلبات.

## Approved Stage 0 revision guardrails — 2026-11-17

Follow B01–B08 in [the authoritative business baseline](ECOMMERCE_MASTER_REFERENCE.md#approved-business-baseline--2026-11-17): physical products only; external delivery company and structured delivery reports; Visa and Mastercard only; JOD for Jordan / KWD for Kuwait display and USD charging with immutable FX provenance and rounding; anonymous browsing/cart followed by Google or Apple authentication after cart confirmation and before checkout/payment; no voluntary returns or exchanges while preserving legally required remedies, payment error refunds and chargebacks; automated tax module deferred while legal tax obligations remain; hosting provider optional locally, warehouse address/location, contact phone and contact email required independently of hosting before fulfillment readiness.

Do not assume a fixed exchange rate or select a payment provider without merchant-specific evidence. Keep display, USD charge and settlement amounts distinct. Stage 0 remains FAIL pending design/operational decisions and owner acceptance. Work on docs/stage-0-revision; do not merge or start Stage 1 without owner approval. This revision authorizes documentation and documentation tests only: no application code, dependency installation or production configuration.
