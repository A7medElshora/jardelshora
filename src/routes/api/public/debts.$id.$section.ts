import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  badInput,
  databaseError,
  json,
  preflight,
  readBody,
  success,
  withInventoryApi,
} from "@/lib/inventory.server";

const IdSchema = z.string().uuid();
const ItemSchema = z.object({
  item_name: z.string().trim().min(1).max(160),
  entry_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  quantity: z.number().finite().positive(),
  unit_price: z.number().finite().positive(),
  note: z.string().trim().max(500).nullable().optional(),
});
const PaymentSchema = z.object({
  payment_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  amount: z.number().finite().positive(),
  note: z.string().trim().max(500).nullable().optional(),
});

export const Route = createFileRoute("/api/public/debts/$id/$section")({
  server: {
    handlers: {
      OPTIONS: async () => preflight(),
      GET: async ({ request, params }) =>
        withInventoryApi(request, async (client) => {
          if (!IdSchema.safeParse(params.id).success) return badInput("معرّف المديونية غير صحيح");
          if (params.section !== "items" && params.section !== "payments")
            return json({ success: false, error: "المسار الفرعي غير موجود" }, 404);
          const table = params.section === "items" ? "debt_items" : "debt_payments";
          const orderColumn = params.section === "items" ? "entry_date" : "payment_date";
          const { data, error } = await client
            .from(table)
            .select("*")
            .eq("debt_id", params.id)
            .order(orderColumn, { ascending: false });
          if (error) return databaseError(error);
          return success(data ?? []);
        }),
      POST: async ({ request, params }) =>
        withInventoryApi(request, async (client) => {
          if (!IdSchema.safeParse(params.id).success) return badInput("معرّف المديونية غير صحيح");

          if (params.section === "items") {
            const parsed = ItemSchema.safeParse(await readBody(request));
            if (!parsed.success)
              return badInput("بيانات بند المديونية غير صحيحة", parsed.error.flatten());
            const { data, error } = await client.rpc("inventory_add_debt_item", {
              p_debt_id: params.id,
              p_item_name: parsed.data.item_name,
              p_entry_date:
                parsed.data.entry_date ??
                new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date()),
              p_quantity: parsed.data.quantity,
              p_unit_price: parsed.data.unit_price,
              p_note: parsed.data.note ?? null,
            });
            if (error) return databaseError(error);
            return success(data, 201);
          }

          if (params.section === "payments") {
            const parsed = PaymentSchema.safeParse(await readBody(request));
            if (!parsed.success)
              return badInput("بيانات دفعة المديونية غير صحيحة", parsed.error.flatten());
            const { data, error } = await client.rpc("inventory_add_debt_payment", {
              p_debt_id: params.id,
              p_payment_date:
                parsed.data.payment_date ??
                new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date()),
              p_amount: parsed.data.amount,
              p_note: parsed.data.note ?? null,
            });
            if (error) return databaseError(error);
            return success(data, 201);
          }

          return json({ success: false, error: "المسار الفرعي غير موجود" }, 404);
        }),
    },
  },
});
