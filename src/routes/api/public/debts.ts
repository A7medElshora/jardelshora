import { createFileRoute } from "@tanstack/react-router";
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
import { z } from "zod";

const DebtSchema = z.object({
  creditor_name: z.string().trim().min(1).max(160),
  note: z.string().trim().max(1000).nullable().optional(),
});

export const Route = createFileRoute("/api/public/debts")({
  server: {
    handlers: {
      OPTIONS: async () => preflight(),
      GET: async ({ request }) =>
        withInventoryApi(request, async (client) => {
          const [debtsResult, itemsResult, paymentsResult] = await Promise.all([
            client.from("debts").select("*").order("creditor_name"),
            client.from("debt_items").select("*").order("entry_date", { ascending: false }),
            client.from("debt_payments").select("*").order("payment_date", { ascending: false }),
          ]);
          if (debtsResult.error) return databaseError(debtsResult.error);
          if (itemsResult.error) return databaseError(itemsResult.error);
          if (paymentsResult.error) return databaseError(paymentsResult.error);

          const items = itemsResult.data ?? [];
          const payments = paymentsResult.data ?? [];
          return success(
            (debtsResult.data ?? []).map((debt) => {
              const debtItems = items.filter((item) => item.debt_id === debt.id);
              const debtPayments = payments.filter((payment) => payment.debt_id === debt.id);
              return {
                ...debt,
                ...calculateDebtBalance(debtItems, debtPayments),
                items: debtItems,
                payments: debtPayments,
              };
            }),
          );
        }),
      POST: async ({ request }) =>
        withInventoryApi(request, async (client) => {
          const parsed = DebtSchema.safeParse(await readBody(request));
          if (!parsed.success)
            return badInput("بيانات المديونية غير صحيحة", parsed.error.flatten());
          const { data, error } = await client
            .from("debts")
            .insert(parsed.data)
            .select("*")
            .single();
          if (error) return databaseError(error);
          return success(
            {
              ...data,
              originalAmount: 0,
              paidAmount: 0,
              remainingAmount: 0,
              items: [],
              payments: [],
            },
            201,
          );
        }),
    },
  },
});
