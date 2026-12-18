export type LoftyErrorCode =
  | 'unauthorized'
  | 'trading_disabled'
  | 'test_key_not_allowed'
  | 'kyc_incomplete'
  | 'idempotency_conflict'
  | 'idempotency_in_progress'
  | 'missing_idempotency_key'
  | 'invalid_body'
  | 'property_not_found'
  | 'governance_disabled'
  | 'governance_changed'
  | 'governance_unavailable'
  | 'election_not_found'
  | 'election_not_open'
  | 'already_voted'
  | 'invalid_vote_choice'
  | 'invalid_motion'
  | 'motion_cooldown'
  | 'motion_account_limit'
  | 'motion_second_limit'
  | 'motion_edit_limit'
  | 'motion_resubmit_limit'
  | 'motion_withdraw_limit'
  | 'invalid_cursor'
  | 'discussion_not_found'
  | 'invalid_status'
  | 'not_enabled'
  | 'not_eligible'
  | 'duplicate_account'
  | 'rate_limited'
  | 'not_found'
  | 'bad_request'
  | 'missing_field'
  | 'invalid_field'
  | 'invalid_order'
  | 'quote_unavailable'
  | 'order_rejected'
  | 'order_in_progress'
  | 'order_not_found'
  | 'order_not_owned'
  | 'order_locked'
  | 'conflict'
  | 'payout_payee_unavailable'
  | 'amm_trading_paused'
  | 'pool_not_found'
  | 'pool_buy_disabled'
  | 'pool_sell_disabled'
  | 'pool_unavailable'
  | 'use_market_order'
  | 'slippage_exceeded'
  | 'insufficient_liquidity'
  | 'no_wallet'
  | 'account_migration_in_progress'
  | 'settlement_paused'
  | 'settlement_changed'
  | 'withdrawal_in_progress'
  | 'withdrawal_pending'
  | 'internal_error'
  | (string & {});

export interface LoftyErrorBody {
  code: LoftyErrorCode;
  message: string;
  field?: string;
  hint?: string;
}

/**
 * Base error class for all Lofty API errors. Check `statusCode` and `code`
 * to distinguish error types programmatically.
 */
export class LoftyError extends Error {
  readonly statusCode: number;
  readonly code: LoftyErrorCode;
  readonly field?: string;
  readonly hint?: string;
  /**
   * The `Idempotency-Key` the failed write was sent with (yours, or the one the SDK made).
   * Pass it as the second argument of the same call to send it again without a second effect.
   * Absent on reads. Also set on timeout and network errors of a write (plain `Error` objects):
   * read it with `idempotencyKeyOf(err)`.
   */
  declare readonly idempotencyKey?: string;

  constructor(statusCode: number, body: LoftyErrorBody) {
    super(body.message);
    this.name = 'LoftyError';
    this.statusCode = statusCode;
    this.code = body.code;
    this.field = body.field;
    this.hint = body.hint;
  }
}

/**
 * Client-side guard for required path parameters. An empty id would otherwise
 * produce a path like `/public/v1/properties/`, which API Gateway routes to the
 * LIST endpoint (trailing slashes are ignored) instead of returning a 404.
 */
export function requirePathParam(value: string | number | null | undefined, name: string): void {
  if (value === null || value === undefined || String(value).trim() === '') {
    throw new LoftyError(400, {
      code: 'missing_field',
      message: `${name} is required.`,
      field: name,
    });
  }
}

/**
 * Thrown when the API key is missing, revoked, or invalid.
 */
export class LoftyAuthError extends LoftyError {
  constructor(body: LoftyErrorBody) {
    super(401, body);
    this.name = 'LoftyAuthError';
  }
}

/**
 * Thrown when the API key does not have trading enabled.
 * Enable trading in your Lofty account dashboard.
 */
export class LoftyTradingDisabledError extends LoftyError {
  constructor(body: LoftyErrorBody) {
    super(403, body);
    this.name = 'LoftyTradingDisabledError';
  }
}

/**
 * Thrown when the rate limit is exceeded.
 * Retry after `retryAfter` seconds.
 */
export class LoftyRateLimitError extends LoftyError {
  /** Seconds to wait before retrying. */
  readonly retryAfter: number;
  /** Unix timestamp (seconds) when the rate-limit window resets. */
  readonly resetAt: number;

  constructor(body: LoftyErrorBody, retryAfter: number, resetAt: number) {
    super(429, body);
    this.name = 'LoftyRateLimitError';
    this.retryAfter = retryAfter;
    this.resetAt = resetAt;
  }
}

/**
 * The `Idempotency-Key` of a failed write, from any error the SDK throws for it: an API error
 * (`LoftyError`), a timeout or a network error. `undefined` for reads and for other errors.
 *
 * @example
 * try {
 *   await lofty.orders.create(params);
 * } catch (err) {
 *   const key = idempotencyKeyOf(err);
 *   // timeout: the order may exist. The same key cannot create a second one.
 *   if (key) await lofty.orders.create(params, key);
 * }
 */
export function idempotencyKeyOf(err: unknown): string | undefined {
  const key = (err as { idempotencyKey?: unknown } | null | undefined)?.idempotencyKey;
  return typeof key === 'string' ? key : undefined;
}
