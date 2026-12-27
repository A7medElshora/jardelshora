ALTER TABLE public.taqseemat_profits
  ADD COLUMN IF NOT EXISTS note text;

DO $$
DECLARE
  v_table text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_table IN ARRAY ARRAY[
      'daily_sales',
      'purchases',
      'products',
      'price_history',
      'cigarette_sales',
      'manual_sales',
      'taqseemat_profits',
      'taqseemat_withdrawals',
      'profit_withdrawals',
      'profit_expenses'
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

CREATE OR REPLACE FUNCTION public.inventory_add_purchase(
  p_purchase_date date,
  p_product_id uuid,
  p_quantity numeric,
  p_wholesale_price numeric,
  p_supplier text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_product public.products%ROWTYPE;
  v_purchase public.purchases%ROWTYPE;
  v_new_quantity numeric;
  v_new_price numeric;
  v_old_price numeric;
  v_changed boolean;
BEGIN
  SELECT * INTO v_product
  FROM public.products
  WHERE id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'الصنف غير موجود' USING ERRCODE = 'P0002';
  END IF;
  IF p_quantity IS NULL OR p_quantity <= 0 OR p_wholesale_price IS NULL OR p_wholesale_price <= 0 THEN
    RAISE EXCEPTION 'الكمية والسعر يجب أن يكونا أكبر من صفر' USING ERRCODE = '22023';
  END IF;

  v_new_quantity := v_product.quantity + p_quantity;
  v_old_price := v_product.wholesale_price;
  v_new_price := CASE
    WHEN v_product.quantity > 0 AND v_product.wholesale_price > 0
      THEN round(((v_product.quantity * v_product.wholesale_price) + (p_quantity * p_wholesale_price)) / v_new_quantity, 2)
    ELSE p_wholesale_price
  END;
  v_changed := abs(v_new_price - v_product.wholesale_price) > 0.001 AND v_product.quantity > 0;

  INSERT INTO public.purchases (purchase_date, product_id, quantity, wholesale_price, supplier)
  VALUES (p_purchase_date, p_product_id, p_quantity, p_wholesale_price, p_supplier)
  RETURNING * INTO v_purchase;

  UPDATE public.products
  SET quantity = v_new_quantity, wholesale_price = v_new_price
  WHERE id = p_product_id
  RETURNING * INTO v_product;

  IF v_changed THEN
    INSERT INTO public.price_history (product_id, old_price, new_price, reason, changed_by)
    VALUES (
      p_product_id,
      v_old_price,
      v_new_price,
      'تم احتساب متوسط التكلفة المرجح بعد إضافة كمية جديدة بسعر مختلف.',
      'api'
    );
  END IF;

  RETURN jsonb_build_object(
    'purchase', to_jsonb(v_purchase),
    'product', to_jsonb(v_product),
    'old_price', v_old_price,
    'new_price', v_new_price,
    'price_changed', v_changed
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.inventory_set_daily_sale(
  p_product_id uuid,
  p_sale_date date,
  p_quantity_sold numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_product public.products%ROWTYPE;
  v_sale public.daily_sales%ROWTYPE;
  v_previous_quantity numeric := 0;
  v_new_stock numeric;
  v_created boolean;
BEGIN
  IF p_quantity_sold IS NULL OR p_quantity_sold < 0 THEN
    RAISE EXCEPTION 'الكمية المباعة لا يمكن أن تكون سالبة' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_product
  FROM public.products
  WHERE id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'الصنف غير موجود' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_sale
  FROM public.daily_sales
  WHERE product_id = p_product_id AND sale_date = p_sale_date
  FOR UPDATE;

  IF FOUND THEN
    v_created := false;
    v_previous_quantity := v_sale.quantity_sold;
  ELSE
    v_created := true;
  END IF;

  v_new_stock := v_product.quantity - (p_quantity_sold - v_previous_quantity);
  IF v_new_stock < 0 THEN
    RAISE EXCEPTION 'الكمية المتاحة في المخزون (%) لا تكفي', v_product.quantity USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.daily_sales (
    product_id, sale_date, quantity_sold, wholesale_price_snapshot, retail_price_snapshot
  )
  VALUES (
    p_product_id, p_sale_date, p_quantity_sold, v_product.wholesale_price, v_product.retail_price
  )
  ON CONFLICT (sale_date, product_id) DO UPDATE
  SET quantity_sold = EXCLUDED.quantity_sold,
      wholesale_price_snapshot = EXCLUDED.wholesale_price_snapshot,
      retail_price_snapshot = EXCLUDED.retail_price_snapshot
  RETURNING * INTO v_sale;

  UPDATE public.products SET quantity = v_new_stock WHERE id = p_product_id;
  RETURN jsonb_build_object(
    'sale', to_jsonb(v_sale),
    'product', to_jsonb(v_product) || jsonb_build_object('quantity', v_new_stock),
    'created', v_created
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.inventory_delete_daily_sale(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sale public.daily_sales%ROWTYPE;
  v_product_id uuid;
BEGIN
  SELECT product_id INTO v_product_id FROM public.daily_sales WHERE id = p_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('deleted', false);
  END IF;

  PERFORM 1 FROM public.products WHERE id = v_product_id FOR UPDATE;
  SELECT * INTO v_sale FROM public.daily_sales WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('deleted', false);
  END IF;

  UPDATE public.products
  SET quantity = quantity + v_sale.quantity_sold
  WHERE id = v_product_id;

  DELETE FROM public.daily_sales WHERE id = p_id;
  RETURN jsonb_build_object('deleted', true, 'sale', to_jsonb(v_sale));
END;
$$;

CREATE OR REPLACE FUNCTION public.inventory_move_daily_sales(p_from_date date, p_to_date date)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_source record;
  v_destination public.daily_sales%ROWTYPE;
  v_moved integer := 0;
BEGIN
  IF p_from_date = p_to_date THEN
    RETURN jsonb_build_object('from_date', p_from_date, 'to_date', p_to_date, 'moved', 0, 'stock_changed', false);
  END IF;

  FOR v_source IN
    SELECT * FROM public.daily_sales
    WHERE sale_date = p_from_date
    ORDER BY product_id
    FOR UPDATE
  LOOP
    SELECT * INTO v_destination
    FROM public.daily_sales
    WHERE sale_date = p_to_date AND product_id = v_source.product_id
    FOR UPDATE;

    IF FOUND THEN
      UPDATE public.daily_sales
      SET quantity_sold = v_destination.quantity_sold + v_source.quantity_sold
      WHERE id = v_destination.id;
      DELETE FROM public.daily_sales WHERE id = v_source.id;
    ELSE
      UPDATE public.daily_sales SET sale_date = p_to_date WHERE id = v_source.id;
    END IF;
    v_moved := v_moved + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'from_date', p_from_date,
    'to_date', p_to_date,
    'moved', v_moved,
    'stock_changed', false
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.inventory_update_product(p_id uuid, p_patch jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_product public.products%ROWTYPE;
  v_product public.products%ROWTYPE;
BEGIN
  SELECT * INTO v_old_product FROM public.products WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'الصنف غير موجود' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.products SET
    name = COALESCE(p_patch->>'name', name),
    quantity = COALESCE((p_patch->>'quantity')::numeric, quantity),
    wholesale_price = COALESCE((p_patch->>'wholesale_price')::numeric, wholesale_price),
    retail_price = COALESCE((p_patch->>'retail_price')::numeric, retail_price),
    low_stock_threshold = COALESCE((p_patch->>'low_stock_threshold')::numeric, low_stock_threshold)
  WHERE id = p_id
  RETURNING * INTO v_product;

  IF v_product.wholesale_price <> v_old_product.wholesale_price THEN
    INSERT INTO public.price_history (product_id, old_price, new_price, reason, changed_by)
    VALUES (p_id, v_old_product.wholesale_price, v_product.wholesale_price, 'تعديل سعر الجملة عبر واجهة API.', 'api');
  END IF;

  RETURN to_jsonb(v_product);
END;
$$;

REVOKE ALL ON FUNCTION public.inventory_add_purchase(date, uuid, numeric, numeric, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.inventory_set_daily_sale(uuid, date, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.inventory_delete_daily_sale(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.inventory_move_daily_sales(date, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.inventory_update_product(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.inventory_add_purchase(date, uuid, numeric, numeric, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.inventory_set_daily_sale(uuid, date, numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.inventory_delete_daily_sale(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.inventory_move_daily_sales(date, date) TO service_role;
GRANT EXECUTE ON FUNCTION public.inventory_update_product(uuid, jsonb) TO service_role;
