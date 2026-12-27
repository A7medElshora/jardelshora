export type Obligation = {
  id: string;
  name: string;
  aliases: string[];
  target_amount: number;
  frequency: "daily" | "monthly";
};

export type TaqseematWithdrawal = {
  id: string;
  entry_date: string;
  amount: number;
  note: string | null;
};

export function normalizeObligationText(value: string) {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("ar")
    .replace(/[\u064B-\u065F\u0670\u0640]/gu, "")
    .replace(/[أإآ]/gu, "ا")
    .replace(/ى/gu, "ي")
    .replace(/ة/gu, "ه")
    .replace(/\s+/gu, "");
}

export function getObligationMonthReport(
  obligations: Obligation[],
  withdrawals: TaqseematWithdrawal[],
  month: string,
) {
  const [year, monthNumber] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const matchingRows = withdrawals
    .filter((withdrawal) => withdrawal.entry_date.slice(0, 7) === month && withdrawal.note)
    .map((withdrawal) => ({
      ...withdrawal,
      normalizedNote: normalizeObligationText(withdrawal.note ?? ""),
    }));

  const sortedObligations = obligations
    .map((obligation) => ({
      obligation,
      terms: [...new Set([obligation.name, ...obligation.aliases])]
        .map(normalizeObligationText)
        .filter((term) => term.length > 0),
    }))
    .sort(
      (a, b) =>
        b.terms.reduce((max, term) => Math.max(max, term.length), 0) -
        a.terms.reduce((max, term) => Math.max(max, term.length), 0),
    );

  const paidByObligation = new Map<string, Map<string, number>>();
  for (const withdrawal of matchingRows) {
    const matched = sortedObligations.find(({ terms }) =>
      terms.some((term) => withdrawal.normalizedNote.includes(term)),
    );
    if (!matched) continue;

    let days = paidByObligation.get(matched.obligation.id);
    if (!days) {
      days = new Map();
      paidByObligation.set(matched.obligation.id, days);
    }
    days.set(
      withdrawal.entry_date,
      (days.get(withdrawal.entry_date) ?? 0) + Number(withdrawal.amount),
    );
  }

  return obligations.map((obligation) => {
    const paidByDay = paidByObligation.get(obligation.id) ?? new Map<string, number>();
    const paid = [...paidByDay.values()].reduce((total, amount) => total + amount, 0);
    const expected =
      Number(obligation.target_amount) * (obligation.frequency === "daily" ? daysInMonth : 1);
    return {
      ...obligation,
      paid,
      expected,
      remaining: Math.max(0, expected - paid),
      days: [...paidByDay.entries()]
        .sort(([dateA], [dateB]) => dateA.localeCompare(dateB))
        .map(([date, amount]) => ({ date, amount })),
    };
  });
}
