# واجهة API للمخزون الرئيسي

تعمل الواجهة على جداول Supabase نفسها التي تقرأها صفحات الجرد اليومي، والمضاف، والتقسيمات، والأرباح. لا تستخدم جداول مخزون الكاشير المستقل. تغييرات الجداول العشرة مشتركة بين الواجهة والـ API، واشتراك Supabase Realtime يحدّث استعلامات الصفحات المفتوحة بعد عمليات الإضافة أو التعديل أو الحذف.

## الإعداد والمصادقة

اضبط المتغيرات التالية في بيئة الخادم، ولا تضعها في تطبيق الموبايل أو متغيرات `VITE_`:

- `INVENTORY_API_KEY`: مفتاح عشوائي سري يرسله العميل في `x-api-key`.
- `SUPABASE_URL`: عنوان مشروع Supabase.
- `SUPABASE_SERVICE_ROLE_KEY`: مفتاح الخدمة، يستخدمه الخادم فقط ولا يُرسل للعميل.

كل المسارات، بما فيها القراءة، تتطلب المفتاح. طلبات `OPTIONS` الخاصة بـ CORS لا تتطلبه.

المفتاح يفرض الحماية على مسارات هذه الواجهة. سياسات RLS الحالية تسمح لعميل Supabase العام بالكتابة المباشرة لأن صفحات الويب الحالية تعتمد عليها؛ لذلك لا تمنع هذه الواجهة وحدها تجاوزها بطلب مباشر إلى Supabase. إغلاق الكتابة المباشرة يتطلب نقل كتابات الويب إلى خادم موثّق وتغيير سياسات RLS معًا.

```http
x-api-key: YOUR_INVENTORY_API_KEY
Content-Type: application/json
```

عنوان الأساس المنشور (Base URL):

```text
https://jardelshora.lovable.app/api/public/inventory
```

المسار النسبي: `/api/public/inventory`

## المسارات

### قراءة وكتابة سجل مورد

استبدل `{resource}` بأحد أسماء الجداول المذكورة في جدول الحقول أدناه، واستخدم `{id}` كمعرّف UUID:

| الطريقة          | المسار                                  | الغرض                                                |
| ---------------- | --------------------------------------- | ---------------------------------------------------- |
| `GET`            | `/api/public/inventory/{resource}`      | قائمة السجلات                                        |
| `POST`           | `/api/public/inventory/{resource}`      | إضافة سجل؛ الموارد ذات التاريخ الفريد تعمل كـ upsert |
| `GET`            | `/api/public/inventory/{resource}/{id}` | قراءة سجل واحد                                       |
| `PATCH` أو `PUT` | `/api/public/inventory/{resource}/{id}` | تعديل الحقول المرسلة فقط                             |
| `DELETE`         | `/api/public/inventory/{resource}/{id}` | حذف السجل                                            |

معاملات `GET` للقائمة:

- `date=YYYY-MM-DD` لتاريخ واحد، أو `from=YYYY-MM-DD&to=YYYY-MM-DD` لفترة شاملة.
- `product_id=<uuid>` متاح فقط لـ `daily_sales` و`purchases` و`price_history`.
- `limit` اختياري، من 1 إلى 5000، والقيمة الافتراضية 1000.
- لا تجمع `date` مع `from` أو `to`. التاريخ في `created_at` (سجل الأسعار والمنتجات) يفلتر على حدود اليوم UTC.

### ملخص يوم واحد

```http
GET /api/public/inventory/day?date=2026-12-27
```

يرجع في طلب واحد الأصناف ومبيعات اليوم والوارد وسجل تغييرات الأسعار، وسجلات التقسيمات والمسحوبات، مع ملخص محسوب:

```json
{
  "success": true,
  "data": {
    "date": "2026-12-27",
    "products": [],
    "daily_sales": [],
    "purchases": [],
    "price_history": [],
    "cigarette_sales": null,
    "manual_sales": null,
    "taqseemat_profits": null,
    "taqseemat_withdrawals": [],
    "profit_withdrawals": null,
    "profit_expenses": [],
    "summary": {
      "inventory": {
        "quantity_sold": 0,
        "retail_total": 0,
        "wholesale_total": 0,
        "profit": 0,
        "by_product": []
      },
      "purchases": { "quantity": 0, "cost": 0 },
      "taqseemat": {
        "cigarette_retail": 0,
        "cigarette_wholesale": 0,
        "manual_sales": 0,
        "profit": 0,
        "outgoing_amount": 0,
        "withdrawals": { "cigarettes": 0, "sales": 0 },
        "income_total": 0,
        "balance": 0
      },
      "profits": {
        "daily_sales_profit": 0,
        "taken_amount": 0,
        "expenses": 0,
        "remaining": 0
      }
    }
  }
}
```

`taqseemat.balance` يساوي قطاعي السجائر + المبيعات اليدوية + «خرج» − منصرف السجائر − منصرف المبيعات. `profits.remaining` يحافظ على معادلة صفحة الأرباح: ربح الجرد اليومي − المأخوذ + مصروفات الأرباح.
يتضمن `summary.inventory.by_product` كمية ومبيعات وربح كل صنف لليوم، محسوبة من لقطات الأسعار المخزنة مع البيع.

### نقل يوم الجرد دون تغيير المخزون

```http
POST /api/public/inventory/move-day
```

```json
{ "from_date": "2026-12-26", "to_date": "2026-12-27" }
```

ينقل صفوف `daily_sales` لليوم. عند وجود صف للصنف نفسه في اليوم الوجهة تُجمع الكمية في صف الوجهة ويُحذف صف المصدر؛ لا يتغير `products.quantity`. الاستجابة تتضمن التاريخين وعدد الصفوف المنقولة و`stock_changed: false`.

## الحقول المدعومة

المعرّفات `id` وحقول التوقيت (`created_at` و`updated_at`) ينشئها الخادم تلقائيًا. الحقول الاختيارية في `POST` تستخدم قيم قاعدة البيانات الافتراضية إذا لم تُرسل. كل الحقول المعروضة قابلة للتعديل عبر `PATCH`/`PUT` ما عدا الحقول المحسوبة أو المعرفات؛ تعديل سجل `purchases` غير مدعوم (احذفه وأرسل سجلًا جديدًا بدلًا منه).

| `{resource}`            | حقول `POST` المطلوبة                                                     | اختيارية                                                                       |
| ----------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| `products`              | `name` نص                                                                | `quantity`, `wholesale_price`, `retail_price`, `low_stock_threshold` أرقام ≥ 0 |
| `daily_sales`           | `product_id` UUID، `sale_date` تاريخ، `quantity_sold` رقم ≥ 0            | لا شيء                                                                         |
| `purchases`             | `product_id` UUID، `quantity` رقم > 0، `wholesale_price` رقم > 0         | `purchase_date` تاريخ (افتراضي اليوم بتوقيت القاهرة)، `supplier` نص أو `null`  |
| `price_history`         | `product_id` UUID، `old_price`, `new_price` أرقام ≥ 0                    | `reason`, `changed_by` نص أو `null`                                            |
| `cigarette_sales`       | `sale_date` تاريخ                                                        | `retail_total`, `wholesale_total` أرقام ≥ 0                                    |
| `manual_sales`          | `sale_date` تاريخ، `amount` رقم ≥ 0                                      | لا شيء                                                                         |
| `taqseemat_profits`     | `profit_date` تاريخ، `amount` رقم ≥ 0                                    | `note` نص أو `null`، `outgoing_amount` رقم ≥ 0                                 |
| `taqseemat_withdrawals` | `entry_date` تاريخ، `kind` إما `cigarettes` أو `sales`، `amount` رقم > 0 | `note` نص أو `null`                                                            |
| `profit_withdrawals`    | `profit_date` تاريخ، `taken_amount` رقم ≥ 0                              | `note` نص أو `null`                                                            |
| `profit_expenses`       | `expense_date` تاريخ، `amount` رقم > 0                                   | `reason` نص أو `null`                                                          |

الحقول الاختيارية في التعديل هي الحقول نفسها المذكورة أعلاه، ويمكن إرسال حقل واحد أو أكثر. لا يمكن تغيير `product_id` في سجل بيع موجود. انقل تاريخ البيع باستخدام `move-day`.

## قواعد الحساب والكتابة

- `POST daily_sales` و`PATCH/PUT daily_sales/{id}` يحدّثان رصيد الصنف ذريًا وفق فرق الكمية بين القيمة القديمة والجديدة، ويحفظان أسعار البيع والشراء كلقطة للسجل. حذف سجل البيع يعيد كميته للمخزون. لا يسمح ببيع يتجاوز المخزون؛ يرجع `409`.
- `POST purchases` يسجل الوارد ويزيد كمية المخزون ويحسب متوسط تكلفة الجملة المرجح، مقربًا إلى منزلتين، في معاملة واحدة. عند تغير المتوسط يسجل السعر القديم والجديد والسبب في `price_history`.
- تعديل `products.wholesale_price` عبر API يسجل التغيير في `price_history`.
- `POST` للموارد ذات التاريخ الفريد `cigarette_sales`, `manual_sales`, `taqseemat_profits`, `profit_withdrawals` يستبدل/يحدّث سجل التاريخ نفسه بدل إنشاء سجل مكرر. `daily_sales` يعمل upsert حسب `(sale_date, product_id)`.
- `DELETE purchases/{id}` يحذف سجل الوارد مثل الصفحة الحالية ولا يعكس كمية المخزون أو يعيد حساب المتوسط.
- ملخص الربح يحسبه الخادم من `quantity_sold × (retail_price_snapshot − wholesale_price_snapshot)`، وإجماليات الوارد من صفوف `purchases`.

مثال تسجيل بيع يومي:

```bash
curl -X POST "https://jardelshora.lovable.app/api/public/inventory/daily_sales" \
  -H "x-api-key: YOUR_INVENTORY_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"product_id":"8f4e3f36-ea02-4c46-9e3f-2db30ae16028","sale_date":"2026-12-27","quantity_sold":3}'
```

مثال تسجيل وارد:

```bash
curl -X POST "https://jardelshora.lovable.app/api/public/inventory/purchases" \
  -H "x-api-key: YOUR_INVENTORY_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"product_id":"8f4e3f36-ea02-4c46-9e3f-2db30ae16028","purchase_date":"2026-12-27","quantity":10,"wholesale_price":12.5,"supplier":"المورد"}'
```

مثال حفظ ملاحظة و«خرج» للتقسيمات:

```bash
curl -X POST "https://jardelshora.lovable.app/api/public/inventory/taqseemat_profits" \
  -H "x-api-key: YOUR_INVENTORY_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"profit_date":"2026-12-27","amount":0,"note":"خرج","outgoing_amount":25}'
```

كل نجاح يعيد `{ "success": true, "data": ... }`. الإدراج الجديد يرجع `201`، وتحديث `daily_sales` الموجود عبر upsert يرجع `200`، وكذلك عمليات القراءة والتعديل والحذف وبقية عمليات upsert.

## رموز الأخطاء

شكل الخطأ: `{ "success": false, "error": "رسالة" }`؛ أخطاء التحقق قد تتضمن `details` من Zod.

| HTTP  | المعنى                                                                                                              |
| ----- | ------------------------------------------------------------------------------------------------------------------- |
| `400` | تاريخ أو UUID أو جسم طلب غير صالح، كمية سالبة، أو فلتر غير مدعوم                                                    |
| `401` | مفتاح API مفقود أو غير صحيح                                                                                         |
| `404` | مورد أو سجل أو صنف غير موجود                                                                                        |
| `405` | محاولة تعديل سجل وارد؛ أعد إنشاء السجل بدلًا منه                                                                    |
| `409` | المخزون لا يكفي أو تعارض قيمة فريدة                                                                                 |
| `422` | مرجع مرتبط غير صالح، مثل `product_id` غير موجود                                                                     |
| `500` | خطأ قاعدة بيانات أو إعداد خادم مفقود؛ يتطلب الخادم `INVENTORY_API_KEY` و`SUPABASE_URL` و`SUPABASE_SERVICE_ROLE_KEY` |

## صفحات الالتزامات والمديونيات

تستخدم هذه المسارات المفتاح نفسه `x-api-key` ونفس عنوان الأساس `/api/public`، وتكتب في جداول `obligations`, `debts`, `debt_items`, `debt_payments`, و`debt_item_catalog`. يجب تطبيق المهاجرة `20261227150000_obligations_and_debts.sql` بالإضافة إلى مهاجرة المخزون.

### الالتزامات

| الطريقة  | المسار                                         | الغرض                                                                 |
| -------- | ---------------------------------------------- | --------------------------------------------------------------------- |
| `GET`    | `/api/public/obligations`                      | تعريفات الالتزامات؛ أضف `?month=YYYY-MM` لإرجاع التقرير الشهري الفعلي |
| `GET`    | `/api/public/obligations/report?month=YYYY-MM` | تقرير الشهر (المدفوع حسب اليوم والمستهدف والمتبقي)                    |
| `POST`   | `/api/public/obligations`                      | إضافة التزام                                                          |
| `GET`    | `/api/public/obligations/{id}`                 | قراءة تعريف                                                           |
| `PATCH`  | `/api/public/obligations/{id}`                 | تعديل الحقول المرسلة                                                  |
| `DELETE` | `/api/public/obligations/{id}`                 | حذف تعريف الالتزام دون حذف قيود التقسيمات                             |

حقول الإضافة:

- مطلوب: `name` اسم الالتزام، `target_amount` مبلغ موجب، `frequency` إما `daily` أو `monthly`.
- اختياري: `aliases` مصفوفة أسماء بديلة لمطابقة ملاحظات صفحة التقسيمات (حتى 20 اسمًا).

التقرير يطابق اسم الالتزام أو الاسم البديل مع `note` في `taqseemat_withdrawals`، ويجمع المبلغ حسب اليوم والشهر. تُوحّد صيغ الياء والألف والتاء المربوطة والهاء والتشكيل والمسافات، لذا «جمعية» تطابق «جمعيه» وكذلك الملاحظة التي تبدأ برمز مثل «💰جمعية». إذا انطبق أكثر من التزام على الملاحظة نفسها، تُنسب لاسم المطابقة الأطول فقط. المستهدف الشهري يساوي المبلغ × عدد أيام الشهر للالتزام اليومي، أو المبلغ مرة واحدة للالتزام الشهري.

مثال إضافة جمعية يومية بـ 200 جنيه:

```bash
curl -X POST "https://jardelshora.lovable.app/api/public/obligations" \
  -H "x-api-key: YOUR_INVENTORY_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"name":"جمعية","target_amount":200,"frequency":"daily","aliases":["جمعيه"]}'
```

استجابة التقرير:

```json
{
  "success": true,
  "data": {
    "month": "2026-12",
    "obligations": [
      {
        "id": "uuid",
        "name": "جمعية",
        "frequency": "daily",
        "target_amount": 200,
        "expected": 6200,
        "paid": 400,
        "remaining": 5800,
        "days": [
          { "date": "2026-12-01", "amount": 200 },
          { "date": "2026-12-03", "amount": 200 }
        ]
      }
    ]
  }
}
```

### المديونيات

| الطريقة  | المسار                                         | الغرض                                                              |
| -------- | ---------------------------------------------- | ------------------------------------------------------------------ |
| `GET`    | `/api/public/debts`                            | كل الحسابات وبنودها ومدفوعاتها وإجمالياتها                         |
| `POST`   | `/api/public/debts`                            | إنشاء حساب مورد/جهة                                                |
| `GET`    | `/api/public/debts/{id}`                       | تفاصيل حساب وبنوده ومدفوعاته                                       |
| `PATCH`  | `/api/public/debts/{id}`                       | تعديل `creditor_name` أو `note`                                    |
| `DELETE` | `/api/public/debts/{id}`                       | حذف الحساب وسجلاته التابعة                                         |
| `GET`    | `/api/public/debts/catalog?q=شيبسي`            | قائمة أسماء الأصناف المحفوظة، للبحث/الاقتراح؛ `limit` من 1 إلى 500 |
| `GET`    | `/api/public/debts/{id}/items`                 | بنود الأصناف المحملة على الحساب                                    |
| `POST`   | `/api/public/debts/{id}/items`                 | إضافة صنف للمديونية وحفظ اسمه لإعادة اختياره                       |
| `DELETE` | `/api/public/debts/{id}/items/{item_id}`       | حذف بند من الحساب                                                  |
| `GET`    | `/api/public/debts/{id}/payments`              | دفعات الحساب                                                       |
| `POST`   | `/api/public/debts/{id}/payments`              | تسجيل دفعة؛ يرفض الخادم الدفع الأكبر من الرصيد المتبقي             |
| `DELETE` | `/api/public/debts/{id}/payments/{payment_id}` | حذف دفعة                                                           |

إنشاء الحساب:

```json
{ "creditor_name": "محمود شيبسي", "note": "اختياري" }
```

إضافة بند (إجمالي السطر يحسبه الخادم من الكمية × سعر الوحدة):

```json
{
  "item_name": "شيبسي جبنة",
  "entry_date": "2026-12-27",
  "quantity": 10,
  "unit_price": 100,
  "note": null
}
```

تسجيل دفعة:

```json
{ "payment_date": "2026-12-27", "amount": 400, "note": "دفعة نقدية" }
```

يعيد الحساب الإجماليات `originalAmount` (مجموع البنود)، `paidAmount` (مجموع الدفعات)، و`remainingAmount` = الإجمالي − المدفوع. مثال 10 وحدات × 100 + 5 × 100 = 1500، ثم دفعة 400، ينتج متبقٍ 1100. يتم حفظ اسم كل صنف في الكتالوج تلقائيًا من أول بند، مع آخر سعر وحدة لاستخدامه كاقتراح لاحق. حساب «سجاير المحل» يُسجّل بالطريقة نفسها بإضافة بنود قيمتها الإجمالية ثم تسجيل المبلغ المدفوع كدفعة.

كل مسارات الالتزامات والمديونيات تعيد `400` لمدخلات غير صحيحة، `401` لمفتاح مفقود/خاطئ، `404` لحساب/سجل غير موجود، `409` لتكرار اسم فريد أو دفعة أكبر من الرصيد، و`500` لخطأ قاعدة البيانات/إعداد الخادم. الاستجابات تستخدم الغلاف نفسه `{ "success": true, "data": ... }` أو `{ "success": false, "error": "..." }`.
