import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { calculateDebtBalance } from "@/lib/debt-calculations";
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
const DebtUpdateSchema = z
  .object({
    creditor_name: z.string().trim().min(1).max(160),
    note: z.string().trim().max(1000).nullable(),
  })
  .partial();

export const Route = createFileRoute("/api/public/debts/$id")({
  server: {
    handlers: {
      OPTIONS: async () => preflight(),
      GET: async ({ request, params }) =>
        withInventoryApi(request, async (client) => {
          if (!IdSchema.safeParse(params.id).success) return badInput("معرّف المديونية غير صحيح");
          const [debtResult, itemsResult, paymentsResult] = await Promise.all([
            client.from("debts").select("*").eq("id", params.id).maybeSingle(),
            client
              .from("debt_items")
              .select("*")
              .eq("debt_id", params.id)
              .order("entry_date", { ascending: false }),
            client
              .from("debt_payments")
              .select("*")
              .eq("debt_id", params.id)
              .order("payment_date", { ascending: false }),
          ]);
          if (debtResult.error) return databaseError(debtResult.error);
          if (itemsResult.error) return databaseError(itemsResult.error);
          if (paymentsResult.error) return databaseError(paymentsResult.error);
          if (!debtResult.data) return json({ success: false, error: "المديونية غير موجودة" }, 404);
          const items = itemsResult.data ?? [];
          const payments = paymentsResult.data ?? [];
          return success({
            ...debtResult.data,
            ...calculateDebtBalance(items, payments),
            items,
            payments,
          });
        }),
      PATCH: async ({ request, params }) =>
        withInventoryApi(request, async (client) => {
          if (!IdSchema.safeParse(params.id).success) return badInput("معرّف المديونية غير صحيح");
          const parsed = DebtUpdateSchema.safeParse(await readBody(request));
          if (!parsed.success || Object.keys(parsed.data).length === 0)
            return badInput(
              "أرسل حقولًا صحيحة للتعديل",
              parsed.success ? undefined : parsed.error.flatten(),
            );
          const { data, error } = await client
            .from("debts")
            .update(parsed.data)
            .eq("id", params.id)
            .select("*")
            .maybeSingle();
          if (error) return databaseError(error);
          if (!data) return json({ success: false, error: "المديونية غير موجودة" }, 404);
          return success(data);
        }),
      DELETE: async ({ request, params }) =>
        withInventoryApi(request, async (client) => {
          if (!IdSchema.safeParse(params.id).success) return badInput("معرّف المديونية غير صحيح");
          const { data, error } = await client
            .from("debts")
            .delete()
            .eq("id", params.id)
            .select("id");
          if (error) return databaseError(error);
          if (!data?.length) return json({ success: false, error: "المديونية غير موجودة" }, 404);
          return success({ deleted: true });
        }),
    },
  },
});
