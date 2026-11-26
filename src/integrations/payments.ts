import { loadIntegration } from "./registry";

export const PAYMENT_METHODS = {
  CASH: "Cash",
  BKASH: "bKash",
  NAGAD: "Nagad",
  ROCKET: "Rocket",
  BANK: "Bank transfer",
  CARD: "Card",
  GATEWAY: "Online gateway",
  OTHER: "Other",
} as const;
export type PaymentMethod = keyof typeof PAYMENT_METHODS;

export type CheckoutSession = { redirectUrl: string; providerRef: string };

export interface PaymentProviderInterface {
  readonly key: string;
  /** Whether this provider can take money online right now (credentials present + enabled). */
  isAvailable(): Promise<boolean>;
  /** Create a hosted checkout. Manual providers return null: the customer pays out-of-band and submits a TrxID. */
  createCheckout(input: { bookingCode: string; amount: number; callbackUrl: string }): Promise<CheckoutSession | null>;
  /** Verify a payment with the provider. Manual providers require staff verification. */
  verify(providerRef: string): Promise<{ status: "COMPLETED" | "FAILED" | "PENDING"; transactionId?: string }>;
}

/** Cash / send-money flows: always available, verified by staff in the admin panel. */
export const manualProvider: PaymentProviderInterface = {
  key: "payment.manual",
  async isAvailable() {
    return true;
  },
  async createCheckout() {
    return null;
  },
  async verify() {
    return { status: "PENDING" };
  },
};

/**
 * bKash Tokenized Checkout — intentionally not implemented beyond the interface.
 * Endpoints, headers and the grant-token flow must come from the official merchant
 * integration guide supplied with credentials. Until then isAvailable() is false and
 * the UI falls back to manual bKash "Send Money" with TrxID verification.
 */
export const bkashProvider: PaymentProviderInterface = {
  key: "payment.bkash",
  async isAvailable() {
    const i = await loadIntegration("payment.bkash");
    void i; // enable once the official adapter is implemented
    return false;
  },
  async createCheckout() {
    throw new Error("bKash gateway is awaiting merchant credentials and official integration docs");
  },
  async verify() {
    throw new Error("bKash gateway is awaiting merchant credentials and official integration docs");
  },
};
