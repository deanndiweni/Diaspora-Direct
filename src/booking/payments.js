// Four ways to pay, all in pounds sterling. Card uses the existing Stripe
// checkout. Wise, PayPal and bank transfer use a link or account details when
// those are configured, and otherwise stay awaiting payment for the team.

export const PAY_METHODS = [
  { id: "wise", label: "Wise payment link" },
  { id: "paypal", label: "PayPal" },
  { id: "bank", label: "Bank transfer" },
  { id: "card", label: "Card" },
];

export const WISE_PAYMENT_LINK = import.meta.env.VITE_WISE_PAYMENT_LINK || "";
export const PAYPAL_LINK = import.meta.env.VITE_PAYPAL_LINK || "";

export function payMethodLabel(id) {
  const found = PAY_METHODS.find((m) => m.id === id);
  return found ? found.label : "Payment";
}

export function payCta(method, formattedAmount) {
  if (method === "card") return `Pay ${formattedAmount} by card`;
  if (method === "wise") return `Pay ${formattedAmount} by Wise`;
  if (method === "paypal") return `Pay ${formattedAmount} by PayPal`;
  return `Pay ${formattedAmount} by bank transfer`;
}
