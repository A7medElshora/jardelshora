import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database, Json } from "@/integrations/supabase/types";

type InventoryFunctions = {
  inventory_add_debt_item: {
    Args: {
      p_debt_id: string;
      p_entry_date: string;
      p_item_name: string;
      p_note: string | null;
      p_quantity: number;
      p_unit_price: number;
    };
    inventory_add_debt_payment: {
      Args: {
        p_amount: number;
        p_debt_id: string;
        p_note: string | null;
        p_payment_date: string;
      };
      Returns: Json;
    };
    Returns: Json;
  };
  inventory_add_purchase: {
    Args: {
      p_product_id: string;
      p_purchase_date: string;
      p_quantity: number;
      p_supplier: string | null;
      p_wholesale_price: number;
    };
    Returns: Json;
  };
  inventory_delete_daily_sale: { Args: { p_id: string }; Returns: Json };
  inventory_move_daily_sales: {
    Args: { p_from_date: string; p_to_date: string };
    Returns: Json;
  };
  inventory_set_daily_sale: {
    Args: { p_product_id: string; p_quantity_sold: number; p_sale_date: string };
    Returns: Json;
  };
  inventory_update_product: { Args: { p_id: string; p_patch: Json }; Returns: Json };
};

type InventoryDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Functions"> & {
    Functions: Database["public"]["Functions"] & InventoryFunctions;
  };
};

export const INVENTORY_RESOURCES = [
  "daily_sales",
  "purchases",
  "products",
  "price_history",
  "cigarette_sales",
  "manual_sales",
  "taqseemat_profits",
  "taqseemat_withdrawals",
  "profit_withdrawals",
  "profit_expenses",
] as const;

export type InventoryResource = (typeof INVENTORY_RESOURCES)[number];
export type InventoryClient = SupabaseClient<InventoryDatabase>;

const DateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "صيغة التاريخ يجب أن تكون YYYY-MM-DD")
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
  }, "التاريخ غير صالح");
const MoneySchema = z.number().finite().min(0);
const PositiveMoneySchema = z.number().finite().positive();
const UuidSchema = z.string().uuid();

const createSchemas: Record<InventoryResource, z.ZodObject<z.ZodRawShape>> = {
  daily_sales: z.object({
    product_id: UuidSchema,
    sale_date: DateSchema,
    quantity_sold: MoneySchema,
  }),
  purchases: z.object({
    product_id: UuidSchema,
    purchase_date: DateSchema.optional(),
    quantity: PositiveMoneySchema,
    wholesale_price: PositiveMoneySchema,
    supplier: z.string().trim().max(200).nullable().optional(),
  }),
  products: z.object({
    name: z.string().trim().min(1).max(200),
    quantity: MoneySchema.optional(),
    wholesale_price: MoneySchema.optional(),
    retail_price: MoneySchema.optional(),
    low_stock_threshold: MoneySchema.optional(),
  }),
  price_history: z.object({
    product_id: UuidSchema,
    old_price: MoneySchema,
    new_price: MoneySchema,
    reason: z.string().trim().max(500).nullable().optional(),
    changed_by: z.string().trim().max(100).nullable().optional(),
  }),
  cigarette_sales: z.object({
    sale_date: DateSchema,
    retail_total: MoneySchema.optional(),
    wholesale_total: MoneySchema.optional(),
  }),
  manual_sales: z.object({
    sale_date: DateSchema,
    amount: MoneySchema,
  }),
  taqseemat_profits: z.object({
    profit_date: DateSchema,
    amount: MoneySchema,
    note: z.string().trim().max(1000).nullable().optional(),
    outgoing_amount: MoneySchema.optional(),
  }),
  taqseemat_withdrawals: z.object({
    entry_date: DateSchema,
    kind: z.enum(["cigarettes", "sales"]),
    amount: PositiveMoneySchema,
    note: z.string().trim().max(500).nullable().optional(),
  }),
  profit_withdrawals: z.object({
    profit_date: DateSchema,
    taken_amount: MoneySchema,
    note: z.string().trim().max(1000).nullable().optional(),
  }),
  profit_expenses: z.object({
    expense_date: DateSchema,
    amount: PositiveMoneySchema,
    reason: z.string().trim().max(500).nullable().optional(),
  }),
};

const updateSchemas: Record<InventoryResource, z.ZodObject<z.ZodRawShape>> = {
  daily_sales: createSchemas.daily_sales.partial(),
  purchases: createSchemas.purchases.partial(),
  products: createSchemas.products.partial(),
  price_history: createSchemas.price_history.partial(),
  cigarette_sales: createSchemas.cigarette_sales.partial(),
  manual_sales: createSchemas.manual_sales.partial(),
  taqseemat_profits: createSchemas.taqseemat_profits.partial(),
  taqseemat_withdrawals: createSchemas.taqseemat_withdrawals.partial(),
  profit_withdrawals: createSchemas.profit_withdrawals.partial(),
  profit_expenses: createSchemas.profit_expenses.partial(),
};

export const INVENTORY_DATE_COLUMNS: Record<InventoryResource, string> = {
  daily_sales: "sale_date",
  purchases: "purchase_date",
  products: "created_at",
  price_history: "created_at",
  cigarette_sales: "sale_date",
  manual_sales: "sale_date",
  taqseemat_profits: "profit_date",
  taqseemat_withdrawals: "entry_date",
  profit_withdrawals: "profit_date",
  profit_expenses: "expense_date",
};

export function isInventoryResource(value: string): value is InventoryResource {
  return (INVENTORY_RESOURCES as readonly string[]).includes(value);
}

export function createInventoryDb(): InventoryClient | null {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!url || !key) return null;

  return createClient<InventoryDatabase>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, x-api-key",
    },
  });
}

export function preflight(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, x-api-key",
    },
  });
}

export function checkInventoryKey(request: Request): Response | null {
  const expected = process.env["INVENTORY_API_KEY"];
  if (!expected?.trim())
    return json({ success: false, error: "INVENTORY_API_KEY غير مُعد على الخادم" }, 500);

  const actual = request.headers.get("x-api-key") ?? "";
  if (actual.length !== expected.length) return json({ success: false, error: "غير مصرح" }, 401);

  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0 ? null : json({ success: false, error: "غير مصرح" }, 401);
}

export async function withInventoryApi(
  request: Request,
  operation: (client: InventoryClient) => Promise<Response>,
): Promise<Response> {
  const denied = checkInventoryKey(request);
  if (denied) return denied;

  try {
    const client = createInventoryDb();
    if (!client)
      return json(
        { success: false, error: "SUPABASE_URL أو SUPABASE_SERVICE_ROLE_KEY غير مُعد على الخادم" },
        500,
      );
    return await operation(client);
  } catch (error) {
    console.error("[Inventory API]", error);
    return json({ success: false, error: "حدث خطأ داخلي أثناء تنفيذ الطلب" }, 500);
  }
}

export async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();
    return body !== null && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function parseCreate(resource: InventoryResource, body: unknown) {
  return createSchemas[resource].safeParse(body);
}

export function parseUpdate(resource: InventoryResource, body: unknown) {
  return updateSchemas[resource].safeParse(body);
}

export function badInput(message: string, details?: unknown): Response {
  return json({ success: false, error: message, ...(details ? { details } : {}) }, 400);
}

export function databaseError(error: { code?: string; message: string }): Response {
  const status =
    error.code === "23505"
      ? 409
      : error.code === "23503"
        ? 422
        : error.code === "23514" || error.code === "22023" || error.code === "22008"
          ? 400
          : error.code === "P0001"
            ? 409
            : error.code === "P0002"
              ? 404
              : 500;
  return json({ success: false, error: error.message }, status);
}

export function success(data: unknown, status = 200): Response {
  return json({ success: true, data }, status);
}

export function parseDateQuery(value: string | null): boolean {
  return value === null || DateSchema.safeParse(value).success;
}

export function parseUuid(value: string): boolean {
  return UuidSchema.safeParse(value).success;
}

export function getUpsertConflict(resource: InventoryResource): string | null {
  switch (resource) {
    case "cigarette_sales":
      return "sale_date";
    case "manual_sales":
      return "sale_date";
    case "taqseemat_profits":
      return "profit_date";
    case "profit_withdrawals":
      return "profit_date";
    default:
      return null;
  }
}
