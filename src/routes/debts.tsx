import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { calculateDebtBalance } from "@/lib/debt-calculations";
import { EGP, todayISO } from "@/lib/format";
import { ArrowDownLeft, ArrowUpRight, HandCoins, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/debts")({
  head: () => ({ meta: [{ title: "المديونيات | الشوره ماركت" }] }),
  component: DebtsPage,
});

type DebtItem = {
  id: string;
  debt_id: string;
  item_name: string;
  entry_date: string;
  quantity: number;
  unit_price: number;
  total_amount: number;
  note: string | null;
};
type DebtPayment = {
  id: string;
  debt_id: string;
  payment_date: string;
  amount: number;
  note: string | null;
};
type DebtAccount = {
  id: string;
  creditor_name: string;
  note: string | null;
  items: DebtItem[];
  payments: DebtPayment[];
  originalAmount: number;
  paidAmount: number;
  remainingAmount: number;
};
type CatalogItem = { item_name: string; last_unit_price: number };

function DebtsPage() {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState("");
  const [creditorName, setCreditorName] = useState("");
  const [itemName, setItemName] = useState("");
  const [itemDate, setItemDate] = useState(todayISO());
  const [quantity, setQuantity] = useState("");
  const [unitPrice, setUnitPrice] = useState("");
  const [itemNote, setItemNote] = useState("");
  const [paymentDate, setPaymentDate] = useState(todayISO());
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentNote, setPaymentNote] = useState("");

  const debtsQuery = useQuery({
    queryKey: ["debt-accounts"],
    queryFn: async (): Promise<DebtAccount[]> => {
      const [debtsResult, itemsResult, paymentsResult] = await Promise.all([
        supabase.from("debts").select("*").order("creditor_name"),
        supabase.from("debt_items").select("*").order("entry_date", { ascending: false }),
        supabase.from("debt_payments").select("*").order("payment_date", { ascending: false }),
      ]);
      if (debtsResult.error) throw debtsResult.error;
      if (itemsResult.error) throw itemsResult.error;
      if (paymentsResult.error) throw paymentsResult.error;
      const items = itemsResult.data as DebtItem[];
      const payments = paymentsResult.data as DebtPayment[];
      return (debtsResult.data ?? []).map((debt) => {
        const debtItems = items.filter((item) => item.debt_id === debt.id);
        const debtPayments = payments.filter((payment) => payment.debt_id === debt.id);
        return {
          ...debt,
          ...calculateDebtBalance(debtItems, debtPayments),
          items: debtItems,
          payments: debtPayments,
        };
      });
    },
  });
  const catalogQuery = useQuery({
    queryKey: ["debt-item-catalog"],
    queryFn: async (): Promise<CatalogItem[]> => {
      const { data, error } = await supabase
        .from("debt_item_catalog")
        .select("*")
        .order("item_name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const debts = debtsQuery.data ?? [];
  const catalog = catalogQuery.data ?? [];
  const selectedDebt = debts.find((debt) => debt.id === selectedId) ?? debts[0];
  const totalRemaining = debts.reduce((total, debt) => total + debt.remainingAmount, 0);

  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["debt-accounts"] }),
      queryClient.invalidateQueries({ queryKey: ["debt-item-catalog"] }),
    ]);
  }

  async function addDebt(event: FormEvent) {
    event.preventDefault();
    if (!creditorName.trim()) return toast.error("اكتب اسم المورد أو جهة المديونية");
    const { data, error } = await supabase
      .from("debts")
      .insert({ creditor_name: creditorName.trim() })
      .select("id")
      .single();
    if (error) {
      toast.error(error.code === "23505" ? "يوجد حساب مديونية بهذا الاسم" : error.message);
      return;
    }
    setCreditorName("");
    setSelectedId(data.id);
    toast.success("تم إنشاء حساب المديونية");
    await refresh();
  }

  function onItemNameChange(value: string) {
    setItemName(value);
    const match = catalog.find(
      (item) => item.item_name.toLocaleLowerCase("ar") === value.trim().toLocaleLowerCase("ar"),
    );
    if (match) setUnitPrice(String(match.last_unit_price));
  }

  async function addItem(event: FormEvent) {
    event.preventDefault();
    if (!selectedDebt) return toast.error("أنشئ حساب مديونية أولًا");
    const qty = Number(quantity);
    const price = Number(unitPrice);
    if (!itemName.trim() || !(qty > 0) || !(price > 0))
      return toast.error("أدخل الصنف والكمية والسعر بشكل صحيح");

    const { error } = await supabase.rpc("inventory_add_debt_item", {
      p_debt_id: selectedDebt.id,
      p_item_name: itemName.trim(),
      p_entry_date: itemDate,
      p_quantity: qty,
      p_unit_price: price,
      p_note: itemNote.trim() || null,
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    setItemName("");
    setQuantity("");
    setUnitPrice("");
    setItemNote("");
    toast.success("تم تسجيل الأصناف على المديونية");
    await refresh();
  }

  async function addPayment(event: FormEvent) {
    event.preventDefault();
    if (!selectedDebt) return toast.error("أنشئ حساب مديونية أولًا");
    const amount = Number(paymentAmount);
    if (!(amount > 0) || !Number.isFinite(amount)) return toast.error("اكتب مبلغًا أكبر من صفر");
    if (amount > selectedDebt.remainingAmount)
      return toast.error("مبلغ السداد أكبر من المتبقي على الحساب");
    const { error } = await supabase.rpc("inventory_add_debt_payment", {
      p_debt_id: selectedDebt.id,
      p_payment_date: paymentDate,
      p_amount: amount,
      p_note: paymentNote.trim() || null,
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    setPaymentAmount("");
    setPaymentNote("");
    toast.success("تم تسجيل الدفعة");
    await refresh();
  }

  async function deleteAccount(debt: DebtAccount) {
    if (!window.confirm(`حذف حساب ${debt.creditor_name}؟ سيُحذف معه سجل البنود والمدفوعات.`))
      return;
    const { error } = await supabase.from("debts").delete().eq("id", debt.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    setSelectedId("");
    toast.success("تم حذف حساب المديونية");
    await refresh();
  }

  async function deleteLedgerRecord(table: "debt_items" | "debt_payments", id: string) {
    if (!window.confirm("حذف هذا السجل من الحساب؟")) return;
    const { error } = await supabase.from(table).delete().eq("id", id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("تم حذف السجل");
    await refresh();
  }

  return (
    <AppShell title="المديونيات">
      <div className="mb-6 grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-border bg-card p-5 shadow-card">
          <div className="text-sm text-muted-foreground">إجمالي المتبقي لكل الجهات</div>
          <div className="mt-2 text-2xl font-extrabold text-destructive">{EGP(totalRemaining)}</div>
        </div>
        <form
          onSubmit={addDebt}
          className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-card p-5 shadow-card"
        >
          <label className="min-w-52 flex-1 space-y-1.5">
            <span className="text-sm font-semibold">مورد أو جهة جديدة</span>
            <input
              value={creditorName}
              onChange={(event) => setCreditorName(event.target.value)}
              className={inputClass}
              placeholder="مثال: محمود شيبسي أو سجاير المحل"
            />
          </label>
          <Button type="submit">
            <Plus className="ms-1 size-4" />
            إضافة حساب
          </Button>
        </form>
      </div>

      <div className="grid gap-6 xl:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="space-y-3">
          <h2 className="font-bold">حسابات الموردين</h2>
          {debts.map((debt) => (
            <button
              key={debt.id}
              onClick={() => setSelectedId(debt.id)}
              className={`w-full rounded-2xl border p-4 text-start shadow-card transition-colors ${selectedDebt?.id === debt.id ? "border-primary bg-primary/5" : "border-border bg-card hover:bg-muted/30"}`}
            >
              <span className="block font-bold">{debt.creditor_name}</span>
              <span className="mt-2 flex justify-between text-sm">
                <span>إجمالي الفواتير</span>
                <span>{EGP(debt.originalAmount)}</span>
              </span>
              <span className="mt-1 flex justify-between text-sm">
                <span>المدفوع</span>
                <span className="text-success">{EGP(debt.paidAmount)}</span>
              </span>
              <span className="mt-1 flex justify-between text-sm font-bold">
                <span>المتبقي</span>
                <span className={debt.remainingAmount > 0 ? "text-destructive" : "text-success"}>
                  {EGP(debt.remainingAmount)}
                </span>
              </span>
            </button>
          ))}
          {!debts.length && (
            <div className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              {debtsQuery.isLoading ? "جارٍ التحميل…" : "أضف حساب المورد لبدء تسجيل المديونية."}
            </div>
          )}
        </aside>

        {selectedDebt ? (
          <section className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-5 shadow-card">
              <div>
                <h2 className="text-xl font-extrabold">{selectedDebt.creditor_name}</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  إجمالي المديونية {EGP(selectedDebt.originalAmount)} − المدفوع{" "}
                  {EGP(selectedDebt.paidAmount)}
                </p>
              </div>
              <div className="text-end">
                <div className="text-xs text-muted-foreground">المتبقي</div>
                <div className="text-xl font-extrabold text-destructive">
                  {EGP(selectedDebt.remainingAmount)}
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void deleteAccount(selectedDebt)}
                className="text-destructive"
              >
                <Trash2 className="ms-1 size-4" />
                حذف الحساب
              </Button>
            </div>

            <div className="grid gap-5 lg:grid-cols-2">
              <form
                onSubmit={addItem}
                className="space-y-3 rounded-2xl border border-border bg-card p-5 shadow-card"
              >
                <h3 className="flex items-center gap-2 font-bold">
                  <ArrowDownLeft className="size-4 text-destructive" />
                  إضافة أصناف للمديونية
                </h3>
                <label className="block space-y-1">
                  <span className="text-sm">الصنف</span>
                  <input
                    list="saved-debt-items"
                    value={itemName}
                    onChange={(event) => onItemNameChange(event.target.value)}
                    className={inputClass}
                    placeholder="اكتب صنفًا أو اختر محفوظًا"
                    required
                  />
                  <datalist id="saved-debt-items">
                    {catalog.map((item) => (
                      <option key={item.item_name} value={item.item_name}>
                        {item.last_unit_price}
                      </option>
                    ))}
                  </datalist>
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="text-sm">التاريخ</span>
                    <input
                      type="date"
                      value={itemDate}
                      onChange={(event) => setItemDate(event.target.value)}
                      className={inputClass}
                      required
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-sm">الكمية</span>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={quantity}
                      onChange={(event) => setQuantity(event.target.value)}
                      className={inputClass}
                      required
                    />
                  </label>
                </div>
                <label className="block space-y-1">
                  <span className="text-sm">سعر الوحدة</span>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={unitPrice}
                    onChange={(event) => setUnitPrice(event.target.value)}
                    className={inputClass}
                    required
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-sm">ملاحظة (اختياري)</span>
                  <input
                    value={itemNote}
                    onChange={(event) => setItemNote(event.target.value)}
                    className={inputClass}
                  />
                </label>
                <div className="text-sm font-bold">
                  إجمالي السطر: {EGP((Number(quantity) || 0) * (Number(unitPrice) || 0))}
                </div>
                <Button type="submit">
                  <Plus className="ms-1 size-4" />
                  تسجيل البند
                </Button>
              </form>

              <form
                onSubmit={addPayment}
                className="space-y-3 rounded-2xl border border-border bg-card p-5 shadow-card"
              >
                <h3 className="flex items-center gap-2 font-bold">
                  <ArrowUpRight className="size-4 text-success" />
                  تسجيل دفعة للمورد
                </h3>
                <label className="block space-y-1">
                  <span className="text-sm">التاريخ</span>
                  <input
                    type="date"
                    value={paymentDate}
                    onChange={(event) => setPaymentDate(event.target.value)}
                    className={inputClass}
                    required
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-sm">المبلغ</span>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    max={Math.max(selectedDebt.remainingAmount, 0)}
                    value={paymentAmount}
                    onChange={(event) => setPaymentAmount(event.target.value)}
                    className={inputClass}
                    required
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-sm">ملاحظة (اختياري)</span>
                  <input
                    value={paymentNote}
                    onChange={(event) => setPaymentNote(event.target.value)}
                    className={inputClass}
                  />
                </label>
                <div className="text-sm text-muted-foreground">
                  الرصيد قبل السداد: {EGP(selectedDebt.remainingAmount)}
                </div>
                <Button type="submit" disabled={selectedDebt.remainingAmount <= 0}>
                  <HandCoins className="ms-1 size-4" />
                  تسجيل الدفعة
                </Button>
              </form>
            </div>

            <LedgerTable
              title="الأصناف المضافة"
              columns={["التاريخ", "الصنف", "الكمية", "سعر الوحدة", "الإجمالي"]}
              rows={selectedDebt.items.map((item) => [
                item.entry_date,
                item.item_name,
                String(item.quantity),
                EGP(item.unit_price),
                EGP(item.total_amount),
              ])}
              onDelete={(index) =>
                void deleteLedgerRecord("debt_items", selectedDebt.items[index].id)
              }
            />
            <LedgerTable
              title="الدفعات المسجلة"
              columns={["التاريخ", "المبلغ", "ملاحظة"]}
              rows={selectedDebt.payments.map((payment) => [
                payment.payment_date,
                EGP(payment.amount),
                payment.note ?? "—",
              ])}
              onDelete={(index) =>
                void deleteLedgerRecord("debt_payments", selectedDebt.payments[index].id)
              }
            />
          </section>
        ) : (
          <div className="grid min-h-64 place-items-center rounded-2xl border border-dashed border-border bg-card text-muted-foreground">
            <div className="text-center">
              <HandCoins className="mx-auto mb-2 size-8" />
              أنشئ أو اختر حساب مديونية لعرض تفاصيله.
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}

const inputClass =
  "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring";

function LedgerTable({
  title,
  columns,
  rows,
  onDelete,
}: {
  title: string;
  columns: string[];
  rows: string[][];
  onDelete: (index: number) => void;
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-card">
      <h3 className="border-b border-border px-5 py-3 font-bold">{title}</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-secondary text-secondary-foreground">
            <tr>
              {columns.map((column) => (
                <th key={column} className="px-4 py-2.5 text-right">
                  {column}
                </th>
              ))}
              <th className="px-4 py-2.5"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row, index) => (
              <tr key={`${row[0]}-${index}`}>
                {row.map((cell, cellIndex) => (
                  <td key={cellIndex} className="px-4 py-2.5">
                    {cell}
                  </td>
                ))}
                <td className="px-4 py-2.5 text-end">
                  <button
                    onClick={() => onDelete(index)}
                    className="text-destructive"
                    aria-label="حذف السجل"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td
                  colSpan={columns.length + 1}
                  className="px-4 py-7 text-center text-muted-foreground"
                >
                  لا توجد سجلات بعد.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
