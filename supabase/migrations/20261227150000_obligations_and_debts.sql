CREATE TABLE public.obligations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  target_amount numeric NOT NULL CHECK (target_amount > 0),
  frequency text NOT NULL CHECK (frequency IN ('daily', 'monthly')),
  aliases text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.debts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creditor_name text NOT NULL UNIQUE,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.debt_item_catalog (
  item_name text PRIMARY KEY,
  last_unit_price numeric NOT NULL DEFAULT 0 CHECK (last_unit_price >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.debt_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  debt_id uuid NOT NULL REFERENCES public.debts(id) ON DELETE CASCADE,
  item_name text NOT NULL REFERENCES public.debt_item_catalog(item_name),
  entry_date date NOT NULL DEFAULT (now() AT TIME ZONE 'Africa/Cairo')::date,
  quantity numeric NOT NULL CHECK (quantity > 0),
  unit_price numeric NOT NULL CHECK (unit_price > 0),
  total_amount numeric GENERATED ALWAYS AS (quantity * unit_price) STORED,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.debt_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  debt_id uuid NOT NULL REFERENCES public.debts(id) ON DELETE CASCADE,
  payment_date date NOT NULL DEFAULT (now() AT TIME ZONE 'Africa/Cairo')::date,
  amount numeric NOT NULL CHECK (amount > 0),
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX debt_items_debt_date_idx ON public.debt_items(debt_id, entry_date DESC);
CREATE INDEX debt_payments_debt_date_idx ON public.debt_payments(debt_id, payment_date DESC);

CREATE TRIGGER obligations_updated_at BEFORE UPDATE ON public.obligations
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER debts_updated_at BEFORE UPDATE ON public.debts
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER debt_item_catalog_updated_at BEFORE UPDATE ON public.debt_item_catalog
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.inventory_add_debt_item(
  p_debt_id uuid,
  p_item_name text,
  p_entry_date date,
  p_quantity numeric,
  p_unit_price numeric,
  p_note text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item public.debt_items%ROWTYPE;
  v_item_name text := btrim(p_item_name);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.debts WHERE id = p_debt_id) THEN
    RAISE EXCEPTION 'جهة المديونية غير موجودة' USING ERRCODE = 'P0002';
  END IF;
  IF v_item_name = '' OR p_quantity IS NULL OR p_quantity <= 0 OR p_unit_price IS NULL OR p_unit_price <= 0 THEN
    RAISE EXCEPTION 'اسم الصنف والكمية والسعر مطلوبة ويجب أن تكون موجبة' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.debt_item_catalog (item_name, last_unit_price)
  VALUES (v_item_name, p_unit_price)
  ON CONFLICT (item_name) DO UPDATE SET last_unit_price = EXCLUDED.last_unit_price;

  INSERT INTO public.debt_items (debt_id, item_name, entry_date, quantity, unit_price, note)
  VALUES (p_debt_id, v_item_name, p_entry_date, p_quantity, p_unit_price, p_note)
  RETURNING * INTO v_item;

  RETURN to_jsonb(v_item);
END;
$$;

CREATE OR REPLACE FUNCTION public.inventory_add_debt_payment(
  p_debt_id uuid,
  p_payment_date date,
  p_amount numeric,
  p_note text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payment public.debt_payments%ROWTYPE;
  v_total numeric;
  v_paid numeric;
BEGIN
  PERFORM 1 FROM public.debts WHERE id = p_debt_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'جهة المديونية غير موجودة' USING ERRCODE = 'P0002';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'مبلغ الدفعة يجب أن يكون أكبر من صفر' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(sum(total_amount), 0) INTO v_total
  FROM public.debt_items WHERE debt_id = p_debt_id;
  SELECT COALESCE(sum(amount), 0) INTO v_paid
  FROM public.debt_payments WHERE debt_id = p_debt_id;
  IF p_amount > v_total - v_paid THEN
    RAISE EXCEPTION 'مبلغ الدفعة أكبر من المتبقي على الحساب (%)', v_total - v_paid USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.debt_payments (debt_id, payment_date, amount, note)
  VALUES (p_debt_id, p_payment_date, p_amount, p_note)
  RETURNING * INTO v_payment;
  RETURN to_jsonb(v_payment);
END;
$$;

DO $$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'obligations',
    'debts',
    'debt_item_catalog',
    'debt_items',
    'debt_payments'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_table);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL USING (true) WITH CHECK (true)',
      v_table || ' open access',
      v_table
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO anon, authenticated', v_table);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', v_table);
  END LOOP;

  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_table IN ARRAY ARRAY[
      'obligations',
      'debts',
      'debt_item_catalog',
      'debt_items',
      'debt_payments'
    ] LOOP
      IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = v_table
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
      END IF;
    END LOOP;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.inventory_add_debt_item(uuid, text, date, numeric, numeric, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.inventory_add_debt_item(uuid, text, date, numeric, numeric, text)
TO service_role;
REVOKE ALL ON FUNCTION public.inventory_add_debt_payment(uuid, date, numeric, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.inventory_add_debt_payment(uuid, date, numeric, text)
TO service_role;
