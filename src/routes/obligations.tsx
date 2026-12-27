import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent, type ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { EGP, todayISO } from "@/lib/format";
import {
  getObligationMonthReport,
  type Obligation,
  type TaqseematWithdrawal,
} from "@/lib/obligations";
import { CalendarDays, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/obligations")({
  head: () => ({ meta: [{ title: "الالتزامات | الشوره ماركت" }] }),
  component: ObligationsPage,
});

type Report = ReturnType<typeof getObligationMonthReport>;

function ObligationsPage() {
  const queryClient = useQueryClient();
  const monthNow = todayISO().slice(0, 7);
  const [month, setMonth] = useState(monthNow);
  const [name, setName] = useState("");
  const [aliases, setAliases] = useState("");
  const [targetAmount, setTargetAmount] = useState("");
  const [frequency, setFrequency] = useState<"daily" | "monthly">("daily");
  const [editingId, setEditingId] = useState<string | null>(null);

  const reportQuery = useQuery({
    queryKey: ["obligations-report", month],
    queryFn: async (): Promise<Report> => {
      const start = `${month}-01`;
      const end = new Date(`${start}T00:00:00.000Z`);
      end.setUTCMonth(end.getUTCMonth() + 1);
      const [obligationsResult, withdrawalsResult] = await Promise.all([
        supabase.from("obligations").select("*").order("name"),
        supabase
          .from("taqseemat_withdrawals")
          .select("id, entry_date, amount, note")
          .gte("entry_date", start)
          .lt("entry_date", end.toISOString().slice(0, 10))
          .order("entry_date"),
      ]);
      if (obligationsResult.error) throw obligationsResult.error;
      if (withdrawalsResult.error) throw withdrawalsResult.error;
      return getObligationMonthReport(
        obligationsResult.data as Obligation[],
        withdrawalsResult.data as TaqseematWithdrawal[],
        month,
      );
    },
  });
  const rows = reportQuery.data ?? [];
  const totals = rows.reduce(
    (sum, row) => ({
      expected: sum.expected + row.expected,
      paid: sum.paid + row.paid,
      remaining: sum.remaining + row.remaining,
    }),
    { expected: 0, paid: 0, remaining: 0 },
  );

  function resetForm() {
    setName("");
    setAliases("");
    setTargetAmount("");
    setFrequency("daily");
    setEditingId(null);
  }

  async function saveObligation(event: FormEvent) {
    event.preventDefault();
    const target = Number(targetAmount);
    if (!name.trim() || !(target > 0) || !Number.isFinite(target)) {
      toast.error("اكتب اسم الالتزام ومبلغًا أكبر من صفر");
      return;
    }

    const payload = {
      name: name.trim(),
      target_amount: target,
      frequency,
      aliases: [
        ...new Set(
          aliases
            .split(",")
            .map((alias) => alias.trim())
            .filter(Boolean),
        ),
      ],
    };
    const query = supabase.from("obligations");
    const result = editingId
      ? await query.update(payload).eq("id", editingId)
      : await query.insert(payload);
    if (result.error) {
      toast.error(
        result.error.code === "23505" ? "يوجد التزام بهذا الاسم بالفعل" : result.error.message,
      );
      return;
    }
    toast.success(editingId ? "تم تعديل الالتزام" : "تم إضافة الالتزام");
    resetForm();
    await queryClient.invalidateQueries({ queryKey: ["obligations-report"] });
  }

  function editObligation(row: Report[number]) {
    setEditingId(row.id);
    setName(row.name);
    setAliases(row.aliases.join(", "));
    setTargetAmount(String(row.target_amount));
    setFrequency(row.frequency);
  }

  async function deleteObligation(id: string) {
    if (!window.confirm("حذف تعريف الالتزام؟ لن تُحذف قيود التقسيمات.")) return;
    const { error } = await supabase.from("obligations").delete().eq("id", id);
    if (error) {
      toast.error(error.message);
      return;
    }
    if (editingId === id) resetForm();
    toast.success("تم حذف تعريف الالتزام");
    await queryClient.invalidateQueries({ queryKey: ["obligations-report"] });
  }

  return (
    <AppShell title="الالتزامات">
      <div className="grid gap-4 md:grid-cols-3 mb-6">
        <SummaryCard title="المستهدف" amount={totals.expected} />
        <SummaryCard title="المسدّد من التقسيمات" amount={totals.paid} />
        <SummaryCard title="المتبقي من المستهدف" amount={totals.remaining} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(300px,1fr)]">
        <section className="bg-card border border-border rounded-2xl shadow-card overflow-hidden">
          <div className="px-5 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-bold flex items-center gap-2">
              <CalendarDays className="size-4" /> متابعة الشهر
            </h2>
            <input
              type="month"
              value={month}
              onChange={(event) => setMonth(event.target.value)}
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
              aria-label="الشهر"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-secondary text-secondary-foreground">
                <tr>
                  <th className="px-4 py-3 text-right">الالتزام</th>
                  <th className="px-4 py-3 text-right">المستهدف</th>
                  <th className="px-4 py-3 text-right">المسدّد</th>
                  <th className="px-4 py-3 text-right">المتبقي</th>
                  <th className="px-4 py-3 text-right">الأيام المسددة</th>
                  <th className="px-4 py-3"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((row) => (
                  <tr key={row.id} className="align-top hover:bg-muted/30">
                    <td className="px-4 py-3">
                      <div className="font-bold">{row.name}</div>
                      <div className="text-xs text-muted-foreground mt-1">
                        {row.frequency === "daily" ? `${EGP(row.target_amount)} يوميًا` : "شهري"}
                        {row.aliases.length > 0 && ` · يطابق: ${row.aliases.join("، ")}`}
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{EGP(row.expected)}</td>
                    <td className="px-4 py-3 text-success font-bold whitespace-nowrap">
                      {EGP(row.paid)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{EGP(row.remaining)}</td>
                    <td className="px-4 py-3 min-w-48">
                      {row.days.length === 0 ? (
                        <span className="text-muted-foreground">لا توجد دفعات مطابقة</span>
                      ) : (
                        <div className="space-y-1">
                          {row.days.map((day) => (
                            <div key={day.date} className="flex justify-between gap-3">
                              <span>{day.date}</span>
                              <span className="font-semibold">{EGP(day.amount)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <button
                        onClick={() => editObligation(row)}
                        className="text-primary me-3"
                        aria-label="تعديل الالتزام"
                      >
                        <Pencil className="size-4" />
                      </button>
                      <button
                        onClick={() => void deleteObligation(row.id)}
                        className="text-destructive"
                        aria-label="حذف الالتزام"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">
                      {reportQuery.isLoading
                        ? "جارٍ التحميل…"
                        : "أضف الالتزامات الثابتة لمتابعة سدادها."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="px-5 py-3 text-xs text-muted-foreground border-t border-border">
            تُحتسب الدفعات من «تقسيمات ← المنصرف» عندما تحتوي الملاحظة على اسم الالتزام أو أحد
            الأسماء البديلة. مثال: «جمعية» يطابق «جمعيه» أيضًا.
          </p>
        </section>

        <form
          onSubmit={saveObligation}
          className="bg-card border border-border rounded-2xl shadow-card p-5 space-y-4 h-fit"
        >
          <h2 className="font-bold">{editingId ? "تعديل الالتزام" : "إضافة التزام ثابت"}</h2>
          <Field label="اسم الالتزام">
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              className={inputClass}
              placeholder="مثال: جمعية"
              required
            />
          </Field>
          <Field label="الأسماء البديلة في ملاحظات التقسيمات (اختياري)">
            <input
              value={aliases}
              onChange={(event) => setAliases(event.target.value)}
              className={inputClass}
              placeholder="جمعيه، جمعية البيت"
            />
          </Field>
          <Field label="التكرار">
            <select
              value={frequency}
              onChange={(event) => setFrequency(event.target.value as "daily" | "monthly")}
              className={inputClass}
            >
              <option value="daily">يومي</option>
              <option value="monthly">شهري</option>
            </select>
          </Field>
          <Field
            label={frequency === "daily" ? "المبلغ المستهدف لكل يوم" : "المبلغ المستهدف للشهر"}
          >
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={targetAmount}
              onChange={(event) => setTargetAmount(event.target.value)}
              className={inputClass}
              placeholder="200"
              required
            />
          </Field>
          <div className="flex gap-2">
            <Button type="submit">
              <Plus className="size-4 ms-1" />
              {editingId ? "حفظ التعديل" : "إضافة الالتزام"}
            </Button>
            {editingId && (
              <Button type="button" variant="outline" onClick={resetForm}>
                إلغاء
              </Button>
            )}
          </div>
        </form>
      </div>
    </AppShell>
  );
}

function SummaryCard({ title, amount }: { title: string; amount: number }) {
  return (
    <div className="bg-card border border-border rounded-2xl p-5 shadow-card">
      <div className="text-sm text-muted-foreground">{title}</div>
      <div className="mt-2 text-2xl font-extrabold">{EGP(amount)}</div>
    </div>
  );
}

const inputClass =
  "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-semibold">{label}</span>
      {children}
    </label>
  );
}
