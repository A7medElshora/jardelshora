import { createFileRoute } from "@tanstack/react-router";
import {
  badInput,
  databaseError,
  isInventoryResource,
  json,
  parseUpdate,
  parseUuid,
  preflight,
  readBody,
  success,
  withInventoryApi,
} from "@/lib/inventory.server";
import type { Json } from "@/integrations/supabase/types";

export const Route = createFileRoute("/api/public/inventory/$resource/$id")({
  server: {
    handlers: {
      OPTIONS: async () => preflight(),
      GET: async ({ request, params }) =>
        withInventoryApi(request, async (client) => {
          if (!isInventoryResource(params.resource))
            return json({ success: false, error: "مورد API غير معروف" }, 404);
          if (!parseUuid(params.id)) return badInput("المعرّف غير صحيح");

          const { data, error } = await client
            .from(params.resource)
            .select("*")
            .eq("id", params.id as never)
            .maybeSingle();
          if (error) return databaseError(error);
          if (!data) return json({ success: false, error: "السجل غير موجود" }, 404);
          return success(data);
        }),
      PUT: async ({ request, params }) => updateResource(request, params.resource, params.id),
      PATCH: async ({ request, params }) => updateResource(request, params.resource, params.id),
      DELETE: async ({ request, params }) =>
        withInventoryApi(request, async (client) => {
          if (!isInventoryResource(params.resource))
            return json({ success: false, error: "مورد API غير معروف" }, 404);
          if (!parseUuid(params.id)) return badInput("المعرّف غير صحيح");

          if (params.resource === "daily_sales") {
            const { data, error } = await client.rpc("inventory_delete_daily_sale", {
              p_id: params.id,
            });
            if (error) return databaseError(error);
            if (data && typeof data === "object" && "deleted" in data && data.deleted === false)
              return json({ success: false, error: "السجل غير موجود" }, 404);
            return success(data);
          }

          const { data, error } = await client
            .from(params.resource)
            .delete()
            .eq("id", params.id as never)
            .select("id");
          if (error) return databaseError(error);
          if (!data?.length) return json({ success: false, error: "السجل غير موجود" }, 404);
          return success({ deleted: true });
        }),
    },
  },
});

async function updateResource(
  request: Request,
  rawResource: string,
  id: string,
): Promise<Response> {
  return withInventoryApi(request, async (client) => {
    if (!isInventoryResource(rawResource))
      return json({ success: false, error: "مورد API غير معروف" }, 404);
    if (!parseUuid(id)) return badInput("المعرّف غير صحيح");
    if (rawResource === "purchases")
      return json(
        { success: false, error: "تعديل سجل الوارد غير مدعوم؛ احذفه وأنشئ سجلًا جديدًا" },
        405,
      );
    const parsed = parseUpdate(rawResource, await readBody(request));
    if (!parsed.success) return badInput("بيانات غير صحيحة", parsed.error.flatten());
    const patch = parsed.data as Record<string, unknown>;
    if (Object.keys(patch).length === 0) return badInput("أرسل حقلاً واحداً على الأقل للتعديل");

    if (rawResource === "products") {
      const { data, error } = await client.rpc("inventory_update_product", {
        p_id: id,
        p_patch: patch as Json,
      });
      if (error) return databaseError(error);
      return success(data);
    }

    if (
      rawResource === "daily_sales" &&
      ("product_id" in patch || "sale_date" in patch || "quantity_sold" in patch)
    ) {
      const { data: existing, error: readError } = await client
        .from("daily_sales")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (readError) return databaseError(readError);
      if (!existing) return json({ success: false, error: "السجل غير موجود" }, 404);
      const row = existing as {
        product_id: string;
        sale_date: string;
        quantity_sold: number;
      };
      if (patch.product_id !== undefined && patch.product_id !== row.product_id)
        return badInput("لا يمكن تغيير صنف سجل البيع؛ احذفه وأنشئ سجل البيع الصحيح");
      if (patch.sale_date !== undefined && patch.sale_date !== row.sale_date)
        return badInput(
          "استخدم POST /api/public/inventory/move-day لنقل يوم المبيعات دون تغيير المخزون",
        );
      const { data, error } = await client.rpc("inventory_set_daily_sale", {
        p_product_id: row.product_id,
        p_sale_date: row.sale_date,
        p_quantity_sold: Number(patch.quantity_sold ?? row.quantity_sold),
      });
      if (error) return databaseError(error);
      return success(data);
    }

    const { data, error } = await client
      .from(rawResource)
      .update(patch as never)
      .eq("id", id as never)
      .select("*")
      .maybeSingle();
    if (error) return databaseError(error);
    if (!data) return json({ success: false, error: "السجل غير موجود" }, 404);
    return success(data);
  });
}
