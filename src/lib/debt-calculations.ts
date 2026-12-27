export type DebtItem = { total_amount: number };
export type DebtPayment = { amount: number };

export function calculateDebtBalance(items: DebtItem[], payments: DebtPayment[]) {
  const originalAmount = items.reduce((total, item) => total + Number(item.total_amount), 0);
  const paidAmount = payments.reduce((total, payment) => total + Number(payment.amount), 0);
  return {
    originalAmount,
    paidAmount,
    remainingAmount: Math.max(0, originalAmount - paidAmount),
  };
}
