import { createFileRoute } from "@tanstack/react-router";
import {
  badInput,
  databaseError,
  preflight,
  success,
  withInventoryApi,
} from "@/lib/inventory.server";

export const Route = createFileRoute("/api/public/debts/catalog")({
  server: {
    handlers: {
      OPTIONS: async () => preflight(),
      GET: async ({ request }) =>
        withInventoryApi(request, async (client) => {
          const url = new URL(request.url);
          const rawLimit = Number(url.searchParams.get("limit") ?? 100);
          const search = url.searchParams.get("q")?.trim();
          if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 500)
            return badInput("limit يجب أن يكون رقمًا من 1 إلى 500");

          let query = client
            .from("debt_item_catalog")
            .select("*")
            .order("item_name")
            .limit(rawLimit);
          if (search) query = query.ilike("item_name", `%${search.replace(/[%_,]/g, "")}%`);
          const { data, error } = await query;
          if (error) return databaseError(error);
          return success(data ?? []);
        }),
    },
  },
});
