import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  badInput,
  databaseError,
  json,
  preflight,
  success,
  withInventoryApi,
} from "@/lib/inventory.server";

const IdSchema = z.string().uuid();

export const Route = createFileRoute("/api/public/debts/$id/$section/$recordId")({
  server: {
    handlers: {
      OPTIONS: async () => preflight(),
      DELETE: async ({ request, params }) =>
        withInventoryApi(request, async (client) => {
          if (
            !IdSchema.safeParse(params.id).success ||
            !IdSchema.safeParse(params.recordId).success
          )
            return badInput("معرّف المديونية أو السجل غير صحيح");
          if (params.section !== "items" && params.section !== "payments")
            return json({ success: false, error: "المسار الفرعي غير موجود" }, 404);
          const table = params.section === "items" ? "debt_items" : "debt_payments";
          const { data, error } = await client
            .from(table)
            .delete()
            .eq("id", params.recordId)
            .eq("debt_id", params.id)
            .select("id");
          if (error) return databaseError(error);
          if (!data?.length) return json({ success: false, error: "السجل غير موجود" }, 404);
          return success({ deleted: true });
        }),
    },
  },
});
