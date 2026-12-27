import { createFileRoute } from "@tanstack/react-router";
import { getObligationMonthReport } from "@/lib/obligations";
import {
  badInput,
  databaseError,
  preflight,
  success,
  withInventoryApi,
} from "@/lib/inventory.server";

export const Route = createFileRoute("/api/public/obligations/report")({
  server: {
    handlers: {
      OPTIONS: async () => preflight(),
      GET: async ({ request }) =>
        withInventoryApi(request, async (client) => {
          const month = new URL(request.url).searchParams.get("month");
          if (!month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
            return badInput("الحقل month مطلوب بصيغة YYYY-MM");

          const start = `${month}-01`;
          const next = new Date(`${start}T00:00:00.000Z`);
          next.setUTCMonth(next.getUTCMonth() + 1);
          const [obligationsResult, withdrawalsResult] = await Promise.all([
            client.from("obligations").select("*").order("name"),
            client
              .from("taqseemat_withdrawals")
              .select("id, entry_date, amount, note")
              .gte("entry_date", start)
              .lt("entry_date", next.toISOString().slice(0, 10))
              .order("entry_date"),
          ]);
          if (obligationsResult.error) return databaseError(obligationsResult.error);
          if (withdrawalsResult.error) return databaseError(withdrawalsResult.error);

          return success({
            month,
            obligations: getObligationMonthReport(
              obligationsResult.data ?? [],
              withdrawalsResult.data ?? [],
              month,
            ),
          });
        }),
    },
  },
});
