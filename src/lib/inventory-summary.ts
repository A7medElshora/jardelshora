type DailySale = {
  product_id: string;
  quantity_sold: number;
  wholesale_price_snapshot: number;
  retail_price_snapshot: number;
};

type Purchase = { quantity: number; wholesale_price: number };
type Withdrawal = { kind: string; amount: number };
type ProductSalesTotals = {
  product_id: string;
  quantity_sold: number;
  retail_total: number;
  wholesale_total: number;
  profit: number;
};

export function calculateInventoryDaySummary({
  dailySales,
  purchases,
  cigaretteRetail,
  cigaretteWholesale,
  manualSales,
  taqseematProfit,
  outgoingAmount,
  taqseematWithdrawals,
  profitTaken,
  profitExpenses,
}: {
  dailySales: DailySale[];
  purchases: Purchase[];
  cigaretteRetail: number;
  cigaretteWholesale: number;
  manualSales: number;
  taqseematProfit: number;
  outgoingAmount: number;
  taqseematWithdrawals: Withdrawal[];
  profitTaken: number;
  profitExpenses: number;
}) {
  const sales = dailySales.reduce(
    (totals, sale) => {
      const quantity = Number(sale.quantity_sold);
      totals.quantity += quantity;
      totals.retail += quantity * Number(sale.retail_price_snapshot);
      totals.wholesale += quantity * Number(sale.wholesale_price_snapshot);
      const product = totals.byProduct.get(sale.product_id) ?? {
        product_id: sale.product_id,
        quantity_sold: 0,
        retail_total: 0,
        wholesale_total: 0,
        profit: 0,
      };
      product.quantity_sold += quantity;
      product.retail_total += quantity * Number(sale.retail_price_snapshot);
      product.wholesale_total += quantity * Number(sale.wholesale_price_snapshot);
      product.profit = product.retail_total - product.wholesale_total;
      totals.byProduct.set(sale.product_id, product);
      return totals;
    },
    {
      quantity: 0,
      retail: 0,
      wholesale: 0,
      byProduct: new Map<string, ProductSalesTotals>(),
    },
  );
  const purchaseTotals = purchases.reduce(
    (totals, purchase) => {
      const quantity = Number(purchase.quantity);
      totals.quantity += quantity;
      totals.cost += quantity * Number(purchase.wholesale_price);
      return totals;
    },
    { quantity: 0, cost: 0 },
  );
  const taqseematWithdrawn = taqseematWithdrawals.reduce(
    (totals, withdrawal) => {
      if (withdrawal.kind === "cigarettes" || withdrawal.kind === "sales") {
        totals[withdrawal.kind] += Number(withdrawal.amount);
      }
      return totals;
    },
    { cigarettes: 0, sales: 0 },
  );
  const salesProfit = sales.retail - sales.wholesale;

  return {
    inventory: {
      quantity_sold: sales.quantity,
      retail_total: sales.retail,
      wholesale_total: sales.wholesale,
      profit: salesProfit,
      by_product: [...sales.byProduct.values()].sort((a, b) =>
        a.product_id.localeCompare(b.product_id),
      ),
    },
    purchases: purchaseTotals,
    taqseemat: {
      cigarette_retail: Number(cigaretteRetail),
      cigarette_wholesale: Number(cigaretteWholesale),
      manual_sales: Number(manualSales),
      profit: Number(taqseematProfit),
      outgoing_amount: Number(outgoingAmount),
      withdrawals: taqseematWithdrawn,
      income_total: Number(cigaretteRetail) + Number(manualSales) + Number(taqseematProfit),
      balance:
        Number(cigaretteRetail) +
        Number(manualSales) +
        Number(outgoingAmount) -
        taqseematWithdrawn.cigarettes -
        taqseematWithdrawn.sales,
    },
    profits: {
      daily_sales_profit: salesProfit,
      taken_amount: Number(profitTaken),
      expenses: Number(profitExpenses),
      remaining: salesProfit - Number(profitTaken) + Number(profitExpenses),
    },
  };
}
