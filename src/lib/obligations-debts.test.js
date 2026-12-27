import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculateDebtBalance } from "./debt-calculations.ts";
import { getObligationMonthReport } from "./obligations.ts";

describe("obligations and debt calculations", () => {
  it("matches Arabic yeh variants and aggregates obligation payments by date", () => {
    const report = getObligationMonthReport(
      [
        {
          id: "community",
          name: "جمعية",
          aliases: [],
          target_amount: 200,
          frequency: "daily",
        },
      ],
      [
        { id: "1", entry_date: "2026-02-01", amount: 200, note: "💰جمعية" },
        { id: "2", entry_date: "2026-02-02", amount: 150, note: "💰جمعيه" },
        { id: "3", entry_date: "2026-01-31", amount: 200, note: "جمعية" },
      ],
      "2026-02",
    );

    assert.equal(report[0].expected, 5600);
    assert.equal(report[0].paid, 350);
    assert.equal(report[0].remaining, 5250);
    assert.deepEqual(report[0].days, [
      { date: "2026-02-01", amount: 200 },
      { date: "2026-02-02", amount: 150 },
    ]);
  });

  it("calculates debt from item totals less payments", () => {
    assert.deepEqual(
      calculateDebtBalance([{ total_amount: 1000 }, { total_amount: 500 }], [{ amount: 400 }]),
      { originalAmount: 1500, paidAmount: 400, remainingAmount: 1100 },
    );
  });
});
