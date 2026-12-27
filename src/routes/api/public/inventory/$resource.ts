import { createFileRoute } from "@tanstack/react-router";
import {
  badInput,
  databaseError,
  getUpsertConflict,
  INVENTORY_DATE_COLUMNS,
  isInventoryResource,
  json,
  parseCreate,
  parseDateQuery,
  parseUuid,
  preflight,
  readBody,
  success,
  withInventoryApi,
} from "@/lib/inventory.server";

function nextDate(value: string) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

export const Route = createFileRoute("/api/public/inventory/$resource")({
  server: {
    handlers: {
      OPTIONS: async () => preflight(),
      GET: async ({ request, params }) =>
        withInventoryApi(request, async (client) => {
          if (!isInventoryResource(params.resource))
            return json({ success: false, error: "مورد API غير معروف" }, 404);
          const url = new URL(request.url);
          const from = url.searchParams.get("from");
          const to = url.searchParams.get("to");
          const date = url.searchParams.get("date");
          const productId = url.searchParams.get("product_id");
          const rawLimit = url.searchParams.get("limit");
          const limit = rawLimit === null ? 1000 : Number(rawLimit);

          if (![from, to, date].every(parseDateQuery))
            return badInput("صيغة التاريخ يجب أن تكون YYYY-MM-DD");
          if (date && (from || to)) return badInput("استخدم date أو from/to وليس الاثنين معاً");
          if (!Number.isInteger(limit) || limit < 1 || limit > 5000)
            return badInput("limit يجب أن يكون رقماً صحيحاً من 1 إلى 5000");

          const column = INVENTORY_DATE_COLUMNS[params.resource];
          let query = client.from(params.resource).select("*").limit(limit);
          if (productId) {
            if (!parseUuid(productId)) return badInput("معرّف الصنف غير صحيح");
            if (!["daily_sales", "purchases", "price_history"].includes(params.resource))
              return badInput("فلتر product_id غير مدعوم لهذا المورد");
            query = query.filter("product_id", "eq", productId);
          }

          if (column === "created_at") {
            const start = date ?? from;
            const end = date ?? to;
            if (start) query = query.gte(column as never, `${start}T00:00:00.000Z` as never);
            if (end) query = query.lt(column as never, `${nextDate(end)}T00:00:00.000Z` as never);
          } else {
            if (date) query = query.eq(column as never, date as never);
            if (from) query = query.gte(column as never, from as never);
            if (to) query = query.lte(column as never, to as never);
          }

          const { data, error } = await query.order(column as never, { ascending: false });
          if (error) return databaseError(error);
          return success(data ?? []);
        }),
      POST: async ({ request, params }) =>
        withInventoryApi(request, async (client) => {
          if (!isInventoryResource(params.resource))
            return json({ success: false, error: "مورد API غير معروف" }, 404);
          const parsed = parseCreate(params.resource, await readBody(request));
          if (!parsed.success) return badInput("بيانات غير صحيحة", parsed.error.flatten());
          const input = parsed.data as Record<string, unknown>;

          if (params.resource === "daily_sales") {
            const { data, error } = await client.rpc("inventory_set_daily_sale", {
              p_product_id: String(input.product_id),
              p_sale_date: String(input.sale_date),
              p_quantity_sold: Number(input.quantity_sold),
            });
            if (error) return databaseError(error);
            const created =
              data !== null &&
              typeof data === "object" &&
              !Array.isArray(data) &&
              data.created === true;
            return success(data, created ? 201 : 200);
          }

          if (params.resource === "purchases") {
            const { data, error } = await client.rpc("inventory_add_purchase", {
              p_product_id: String(input.product_id),
              p_purchase_date: String(
                input.purchase_date ??
                  new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date()),
              ),
              p_quantity: Number(input.quantity),
              p_wholesale_price: Number(input.wholesale_price),
              p_supplier: (input.supplier as string | null | undefined) ?? null,
            });
            if (error) return databaseError(error);
            return success(data, 201);
          }

          const conflict = getUpsertConflict(params.resource);
          const operation = conflict
            ? client.from(params.resource).upsert(input as never, { onConflict: conflict })
            : client.from(params.resource).insert(input as never);
          const { data, error } = await operation.select("*").single();
          if (error) return databaseError(error);
          return success(data, conflict ? 200 : 201);
        }),
    },
  },
});
