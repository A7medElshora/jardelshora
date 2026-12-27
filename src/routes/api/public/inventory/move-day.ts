import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  badInput,
  databaseError,
  preflight,
  readBody,
  success,
  withInventoryApi,
} from "@/lib/inventory.server";

const DateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
  });
const MoveSchema = z.object({ from_date: DateSchema, to_date: DateSchema });

export const Route = createFileRoute("/api/public/inventory/move-day")({
  server: {
    handlers: {
      OPTIONS: async () => preflight(),
      POST: async ({ request }) =>
        withInventoryApi(request, async (client) => {
          const parsed = MoveSchema.safeParse(await readBody(request));
          if (!parsed.success)
            return badInput("التاريخان مطلوبان بصيغة YYYY-MM-DD", parsed.error.flatten());
          const { data, error } = await client.rpc("inventory_move_daily_sales", {
            p_from_date: parsed.data.from_date,
            p_to_date: parsed.data.to_date,
          });
          if (error) return databaseError(error);
          return success(data);
        }),
    },
  },
});
