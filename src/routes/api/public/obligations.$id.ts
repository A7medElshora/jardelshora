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
const UpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    target_amount: z.number().finite().positive(),
    frequency: z.enum(["daily", "monthly"]),
    aliases: z.array(z.string().trim().min(1).max(120)).max(20),
  })
  .partial();

export const Route = createFileRoute("/api/public/obligations/$id")({
  server: {
    handlers: {
      OPTIONS: async () => preflight(),
      GET: async ({ request, params }) =>
        withInventoryApi(request, async (client) => {
          if (!IdSchema.safeParse(params.id).success) return badInput("معرّف الالتزام غير صحيح");
          const { data, error } = await client
            .from("obligations")
            .select("*")
            .eq("id", params.id)
            .maybeSingle();
          if (error) return databaseError(error);
          if (!data) return json({ success: false, error: "الالتزام غير موجود" }, 404);
          return success(data);
        }),
      PATCH: async ({ request, params }) =>
        withInventoryApi(request, async (client) => {
          if (!IdSchema.safeParse(params.id).success) return badInput("معرّف الالتزام غير صحيح");
          const parsed = UpdateSchema.safeParse(await readBody(request));
          if (!parsed.success || Object.keys(parsed.data).length === 0)
            return badInput(
              "أرسل حقولًا صحيحة للتعديل",
              parsed.success ? undefined : parsed.error.flatten(),
            );
          const { data, error } = await client
            .from("obligations")
            .update(parsed.data)
            .eq("id", params.id)
            .select("*")
            .maybeSingle();
          if (error) return databaseError(error);
          if (!data) return json({ success: false, error: "الالتزام غير موجود" }, 404);
          return success(data);
        }),
      DELETE: async ({ request, params }) =>
        withInventoryApi(request, async (client) => {
          if (!IdSchema.safeParse(params.id).success) return badInput("معرّف الالتزام غير صحيح");
          const { data, error } = await client
            .from("obligations")
            .delete()
            .eq("id", params.id)
            .select("id");
          if (error) return databaseError(error);
          if (!data?.length) return json({ success: false, error: "الالتزام غير موجود" }, 404);
          return success({ deleted: true });
        }),
    },
  },
});
