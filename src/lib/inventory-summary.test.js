import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculateInventoryDaySummary } from "./inventory-summary.ts";

describe("calculateInventoryDaySummary", () => {
  it("combines shared daily records and keeps manual خرج in the ledger balance", () => {
    const result = calculateInventoryDaySummary({
      dailySales: [
        {
          product_id: "product-1",
          quantity_sold: 2,
          retail_price_snapshot: 15,
          wholesale_price_snapshot: 10,
        },
      ],
      purchases: [{ quantity: 3, wholesale_price: 8 }],
      cigaretteRetail: 100,
      cigaretteWholesale: 70,
      manualSales: 50,
      taqseematProfit: 12,
      outgoingAmount: 7,
      taqseematWithdrawals: [
        { kind: "cigarettes", amount: 20 },
        { kind: "sales", amount: 5 },
      ],
      profitTaken: 4,
      profitExpenses: 1,
    });

    assert.deepEqual(result.inventory, {
      quantity_sold: 2,
      retail_total: 30,
      wholesale_total: 20,
      profit: 10,
      by_product: [
        {
          product_id: "product-1",
          quantity_sold: 2,
          retail_total: 30,
          wholesale_total: 20,
          profit: 10,
        },
      ],
    });
    assert.deepEqual(result.purchases, { quantity: 3, cost: 24 });
    assert.equal(result.taqseemat.balance, 132);
    assert.equal(result.taqseemat.income_total, 162);
    assert.equal(result.profits.remaining, 7);
  });
});
