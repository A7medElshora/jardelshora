type DailyCigaretteSale = { sale_date: string; retail_total: number };
type DailyManualSale = { sale_date: string; amount: number };
type DailyOutgoingAmount = { profit_date: string; outgoing_amount: number | null };
type DailyWithdrawal = {
  entry_date: string;
  kind: "cigarettes" | "sales";
  amount: number;
};

export function calculateTaqseematBalance({
  month,
  cigaretteSales,
  manualSales,
  outgoingAmounts,
  withdrawals,
}: {
  month: string;
  cigaretteSales: DailyCigaretteSale[];
  manualSales: DailyManualSale[];
  outgoingAmounts: DailyOutgoingAmount[];
  withdrawals: DailyWithdrawal[];
}) {
  const [year, monthNumber] = month.split("-").map(Number);
  const netByDate = new Map<string, number>();

  for (const sale of cigaretteSales) {
    netByDate.set(
      sale.sale_date,
      (netByDate.get(sale.sale_date) ?? 0) + Number(sale.retail_total || 0),
    );
  }

  for (const sale of manualSales) {
    netByDate.set(sale.sale_date, (netByDate.get(sale.sale_date) ?? 0) + Number(sale.amount || 0));
  }

  for (const outgoing of outgoingAmounts) {
    netByDate.set(
      outgoing.profit_date,
      (netByDate.get(outgoing.profit_date) ?? 0) + Number(outgoing.outgoing_amount || 0),
    );
  }

  for (const withdrawal of withdrawals) {
    netByDate.set(
      withdrawal.entry_date,
      (netByDate.get(withdrawal.entry_date) ?? 0) - Number(withdrawal.amount || 0),
    );
  }

  const netByMonth = new Map<string, number>();
  for (const [date, net] of netByDate) {
    const dateMonth = date.slice(0, 7);
    netByMonth.set(dateMonth, (netByMonth.get(dateMonth) ?? 0) + net);
  }

  const historicalMonths = [...netByMonth.keys()].filter((dateMonth) => dateMonth < month).sort();
  let carryover = 0;
  if (historicalMonths.length > 0) {
    let monthCursor = historicalMonths[0];
    while (monthCursor < month) {
      carryover = Math.max(0, carryover + (netByMonth.get(monthCursor) ?? 0));
      const [cursorYear, cursorMonth] = monthCursor.split("-").map(Number);
      monthCursor = new Date(Date.UTC(cursorYear, cursorMonth, 1)).toISOString().slice(0, 7);
    }
  }

  const currentMonthNet = netByMonth.get(month) ?? 0;
  return {
    carryover,
    currentMonthNet,
    remaining: carryover + currentMonthNet,
    previousMonthLastDate: new Date(Date.UTC(year, monthNumber - 1, 0)).toISOString().slice(0, 10),
  };
}
