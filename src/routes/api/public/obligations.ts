import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { getObligationMonthReport } from "@/lib/obligations";
import {
  badInput,
  databaseError,
  json,
  preflight,
  readBody,
  success,
  withInventoryApi,
} from "@/lib/inventory.server";

const ObligationSchema = z.object({
  name: z.string().trim().min(1).max(120),
  target_amount: z.number().finite().positive(),
  frequency: z.enum(["daily", "monthly"]),
  aliases: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
});

export const Route = createFileRoute("/api/public/obligations")({
  server: {
    handlers: {
      OPTIONS: async () => preflight(),
      GET: async ({ request }) =>
        withInventoryApi(request, async (client) => {
          const month = new URL(request.url).searchParams.get("month");
          if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
            return badInput("صيغة الشهر يجب أن تكون YYYY-MM");

          const { data: obligations, error } = await client
            .from("obligations")
            .select("*")
            .order("name");
          if (error) return databaseError(error);
          if (!month) return success(obligations ?? []);

          const start = `${month}-01`;
          const next = new Date(`${start}T00:00:00.000Z`);
          next.setUTCMonth(next.getUTCMonth() + 1);
          const { data: withdrawals, error: withdrawalError } = await client
            .from("taqseemat_withdrawals")
            .select("id, entry_date, amount, note")
            .gte("entry_date", start)
            .lt("entry_date", next.toISOString().slice(0, 10))
            .order("entry_date");
          if (withdrawalError) return databaseError(withdrawalError);

          return success({
            month,
            obligations: getObligationMonthReport(obligations ?? [], withdrawals ?? [], month),
          });
        }),
      POST: async ({ request }) =>
        withInventoryApi(request, async (client) => {
          const parsed = ObligationSchema.safeParse(await readBody(request));
          if (!parsed.success) return badInput("بيانات الالتزام غير صحيحة", parsed.error.flatten());
          const { data, error } = await client
            .from("obligations")
            .insert({
              ...parsed.data,
              aliases: [
                ...new Set(parsed.data.aliases.filter((alias) => alias !== parsed.data.name)),
              ],
            })
            .select("*")
            .single();
          if (error) return databaseError(error);
          return success(data, 201);
        }),
    },
  },
});
