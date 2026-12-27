import { createFileRoute } from "@tanstack/react-router";
import { calculateInventoryDaySummary } from "@/lib/inventory-summary";
import {
  badInput,
  databaseError,
  preflight,
  success,
  withInventoryApi,
} from "@/lib/inventory.server";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const Route = createFileRoute("/api/public/inventory/day")({
  server: {
    handlers: {
      OPTIONS: async () => preflight(),
      GET: async ({ request }) =>
        withInventoryApi(request, async (client) => {
          const date = new URL(request.url).searchParams.get("date");
          if (!date || !DATE_PATTERN.test(date))
            return badInput("الحقل date مطلوب بصيغة YYYY-MM-DD");

          const next = new Date(`${date}T00:00:00.000Z`);
          if (Number.isNaN(next.valueOf()) || next.toISOString().slice(0, 10) !== date)
            return badInput("التاريخ غير صالح");
          next.setUTCDate(next.getUTCDate() + 1);
          const nextDay = next.toISOString();

          const [
            productsResult,
            salesResult,
            purchasesResult,
            priceHistoryResult,
            cigaretteResult,
            manualResult,
            taqseematProfitResult,
            taqseematWithdrawalsResult,
            profitWithdrawalResult,
            profitExpensesResult,
          ] = await Promise.all([
            client.from("products").select("*").order("name"),
            client.from("daily_sales").select("*").eq("sale_date", date),
            client.from("purchases").select("*").eq("purchase_date", date).order("created_at"),
            client
              .from("price_history")
              .select("*")
              .gte("created_at", `${date}T00:00:00.000Z`)
              .lt("created_at", nextDay)
              .order("created_at"),
            client.from("cigarette_sales").select("*").eq("sale_date", date).maybeSingle(),
            client.from("manual_sales").select("*").eq("sale_date", date).maybeSingle(),
            client.from("taqseemat_profits").select("*").eq("profit_date", date).maybeSingle(),
            client
              .from("taqseemat_withdrawals")
              .select("*")
              .eq("entry_date", date)
              .order("created_at"),
            client.from("profit_withdrawals").select("*").eq("profit_date", date).maybeSingle(),
            client.from("profit_expenses").select("*").eq("expense_date", date).order("created_at"),
          ]);

          const results = [
            productsResult,
            salesResult,
            purchasesResult,
            priceHistoryResult,
            cigaretteResult,
            manualResult,
            taqseematProfitResult,
            taqseematWithdrawalsResult,
            profitWithdrawalResult,
            profitExpensesResult,
          ];
          const failed = results.find((result) => result.error);
          if (failed?.error) return databaseError(failed.error);

          const products = productsResult.data ?? [];
          const dailySales = salesResult.data ?? [];
          const purchases = purchasesResult.data ?? [];
          const cigaretteSale = cigaretteResult.data;
          const manualSale = manualResult.data;
          const taqseematProfit = taqseematProfitResult.data;
          const taqseematWithdrawals = taqseematWithdrawalsResult.data ?? [];
          const profitWithdrawal = profitWithdrawalResult.data;
          const profitExpenses = profitExpensesResult.data ?? [];

          const summary = calculateInventoryDaySummary({
            dailySales,
            purchases,
            cigaretteRetail: Number(cigaretteSale?.retail_total ?? 0),
            cigaretteWholesale: Number(cigaretteSale?.wholesale_total ?? 0),
            manualSales: Number(manualSale?.amount ?? 0),
            taqseematProfit: Number(taqseematProfit?.amount ?? 0),
            outgoingAmount: Number(taqseematProfit?.outgoing_amount ?? 0),
            taqseematWithdrawals,
            profitTaken: Number(profitWithdrawal?.taken_amount ?? 0),
            profitExpenses: profitExpenses.reduce((total, row) => total + Number(row.amount), 0),
          });

          return success({
            date,
            products,
            daily_sales: dailySales,
            purchases,
            price_history: priceHistoryResult.data ?? [],
            cigarette_sales: cigaretteSale,
            manual_sales: manualSale,
            taqseemat_profits: taqseematProfit,
            taqseemat_withdrawals: taqseematWithdrawals,
            profit_withdrawals: profitWithdrawal,
            profit_expenses: profitExpenses,
            summary,
          });
        }),
    },
  },
});
