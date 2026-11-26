export type SmsSendResult = { ok: true; messageId?: string; raw?: string } | { ok: false; error: string; retryable: boolean; raw?: string };

export interface SMSProviderInterface {
  readonly name: string;
  send(msg: { to: string; message: string }): Promise<SmsSendResult>;
  /** Returns null when the provider has no balance API configured. */
  balance(): Promise<{ ok: true; balance: string } | { ok: false; error: string } | null>;
  /** Lightweight check used by "Test connection". */
  healthCheck(): Promise<{ ok: boolean; message: string }>;
}
