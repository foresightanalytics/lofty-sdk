import type { LoftyClient } from '../client';
import { LoftyError, requirePathParam } from '../errors';
import { MIN_ORDER_QUANTITY, ORDER_STEP, REFERENCE_WINDOW_CHOICES_DAYS } from '../types';
import type {
  Order,
  CreateOrderParams,
  CreateOrderResponse,
  GetMarketQuoteParams,
  GetMarketQuoteResponse,
  GetOrderResponse,
  CancelOrderParams,
  CancelOrderResponse,
  ListOrdersParams,
  ListOrdersResponse,
} from '../types';

const TRIGGER_ORDER_TYPES = ['stop_loss', 'stop_limit', 'trailing_stop'];

const generateIdempotencyKey = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
};

export class OrdersResource {
  constructor(private readonly client: LoftyClient) {}

  /**
   * Place an order on the Lofty exchange. Funded from your account’s USDC or USDL wallet.
   * Trading must be enabled on your API key.
   *
   * `orderType` defaults to `'limit'`. On fractional properties you can also place
   * `stop_loss` / `stop_limit` / `trailing_stop` orders — they rest hidden until
   * the platform's trigger engine fires them (see {@link OrderType}):
   *
   * @example
   * // Stop loss: sell 10 tokens if the 30-day average price falls to $45
   * const { orderId } = await lofty.orders.create({
   *   propertyId: 'prop_123', direction: 'sell', quantity: 10,
   *   orderType: 'stop_loss', triggerPrice: 45,
   * });
   *
   * Optionally apply gift and/or rental-income balance toward a buy with
   * `useGift` / `useRent` (whole US dollars); read the amounts you have from
   * `account.getBalance()`.
   *
   * @example
   * const { orderId } = await lofty.orders.create({
   *   propertyId: 'prop_123',
   *   direction: 'buy',
   *   price: 52.00,
   *   quantity: 10,
   *   useGift: 25, // apply $25 of gift balance; the rest funds from your USDC wallet
   * });
   */
  async create(params: CreateOrderParams, idempotencyKey?: string): Promise<CreateOrderResponse> {
    // Fail locally only on a quantity NO property can accept, rather than on a round trip. The
    // client does not know the property's assetDecimals here, so it checks the union of the
    // per-property rules and leaves the rest to the server:
    //  - the finest grid any property trades on is ORDER_STEP (0.0001, fractional properties);
    //    whole-share properties (assetDecimals 0) are stricter and enforced server-side.
    //  - no property accepts an order below MIN_ORDER_QUANTITY (0.01) tokens: fractional
    //    properties floor there, whole-share properties floor at 1.
    //
    // Coerced with Number() rather than checked with typeof: an untyped JS caller passing "5" was
    // accepted before this guard existed (the API parses the body value), and must keep working.
    const quantity = Number(params.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new LoftyError(400, {
        code: 'invalid_field',
        message: 'quantity must be a number greater than 0.',
        field: 'quantity',
      });
    }
    const steps = quantity / ORDER_STEP;
    if (Math.abs(steps - Math.round(steps)) > 1e-6) {
      throw new LoftyError(400, {
        code: 'invalid_field',
        message: `quantity must be a multiple of ${ORDER_STEP}.`,
        field: 'quantity',
        hint: 'Fractional properties (assetDecimals > 0) trade on a 0.0001 grid; properties with assetDecimals 0 accept whole shares only.',
      });
    }
    if (quantity < MIN_ORDER_QUANTITY) {
      throw new LoftyError(400, {
        code: 'invalid_field',
        message: `quantity must be at least ${MIN_ORDER_QUANTITY}.`,
        field: 'quantity',
        hint: 'The API rejects orders below 0.01 tokens on every property.',
      });
    }
    // Trigger orders: fail locally on shapes the API will reject, so integrators see
    // the problem at the call site instead of a round trip. All values are re-validated
    // server-side; these checks only mirror the contract.
    const orderType = params.orderType;
    const isTriggerOrder = orderType !== undefined && TRIGGER_ORDER_TYPES.includes(orderType);
    if (orderType === 'market') {
      const bps = params.maxSlippageBps;
      if (typeof bps !== 'number' || !Number.isInteger(bps) || bps < 0 || bps >= 10000) {
        throw new LoftyError(400, { code: 'invalid_slippage',
          message: 'Market orders require maxSlippageBps: an integer from 0 to 9999 (100 = 1%).', field: 'maxSlippageBps' });
      }
      if (params.price !== undefined || params.expireAt !== undefined || params.triggerPrice !== undefined
        || params.triggerLimitPrice !== undefined || params.trailPercent !== undefined || params.referenceWindowDays !== undefined
        || params.useGift || params.useRent) {
        throw new LoftyError(400, { code: 'invalid_market_fields',
          message: 'Market orders use quantity and maxSlippageBps. Omit price, expiry, trigger fields, gift and rent.' });
      }
      if (params.limitTotal !== undefined && !(typeof params.limitTotal === 'number' && Number.isFinite(params.limitTotal) && params.limitTotal > 0)) {
        throw new LoftyError(400, { code: 'invalid_field',
          message: 'limitTotal must be a positive number of dollars.', field: 'limitTotal' });
      }
    } else if ((params as { limitTotal?: unknown }).limitTotal !== undefined) {
      throw new LoftyError(400, { code: 'invalid_field',
        message: 'limitTotal applies to market orders only.', field: 'limitTotal' });
    } else if (isTriggerOrder) {
      if (orderType !== 'trailing_stop' && !(Number(params.triggerPrice) > 0)) {
        throw new LoftyError(400, {
          code: 'invalid_trigger_price',
          message: `${orderType} orders require a positive triggerPrice.`,
          field: 'triggerPrice',
        });
      }
      if (orderType === 'stop_limit' && !(Number(params.triggerLimitPrice) > 0)) {
        throw new LoftyError(400, {
          code: 'invalid_trigger_price',
          message: 'stop_limit orders require a positive triggerLimitPrice.',
          field: 'triggerLimitPrice',
        });
      }
      if (orderType === 'trailing_stop') {
        const trail = Number(params.trailPercent);
        if (!Number.isFinite(trail) || trail < 1 || trail > 50) {
          throw new LoftyError(400, {
            code: 'invalid_trail_percent',
            message: 'trailing_stop orders require trailPercent between 1 and 50.',
            field: 'trailPercent',
          });
        }
      }
      if (params.referenceWindowDays !== undefined
        && !(REFERENCE_WINDOW_CHOICES_DAYS as readonly number[]).includes(Number(params.referenceWindowDays))) {
        throw new LoftyError(400, {
          code: 'invalid_trigger_params',
          message: `referenceWindowDays must be one of ${REFERENCE_WINDOW_CHOICES_DAYS.join(', ')}.`,
          field: 'referenceWindowDays',
        });
      }
      if ((Number(params.useGift) || 0) > 0 || (Number(params.useRent) || 0) > 0) {
        throw new LoftyError(400, {
          code: 'invalid_field',
          message: 'Trigger orders are funded from your Lofty USDC wallet only — gift/rent cannot be applied.',
          field: 'orderType',
        });
      }
    } else if (params.price === undefined || params.price === null) {
      throw new LoftyError(400, {
        code: 'missing_field',
        message: 'price is required for limit orders.',
        field: 'price',
      });
    }
    // Gift/rent credit is optional and applies only to a buy. Validated locally
    // (same fail-fast style as quantity, same Number() coercion for untyped JS
    // callers) ONLY when a value is supplied — omitting both leaves the request
    // byte-for-byte unchanged. The authoritative balance check runs server-side.
    for (const [field, value] of [['useGift', params.useGift], ['useRent', params.useRent]] as const) {
      if (value === undefined || value === null) { continue; }
      const amount = Number(value);
      if (!Number.isFinite(amount) || amount < 0) {
        throw new LoftyError(400, {
          code: 'invalid_field',
          message: `${field} must be a non-negative number of dollars.`,
          field,
        });
      }
      if (amount > 0 && params.direction !== 'buy') {
        throw new LoftyError(400, {
          code: 'invalid_field',
          message: `${field} can only be applied to buy orders.`,
          field: 'direction',
        });
      }
    }
    return this.client._request<CreateOrderResponse>('POST', '/public/v1/orders', {
      body: {
        propertyId: params.propertyId,
        direction: params.direction,
        price: params.price,
        quantity: params.quantity,
        expireAt: params.expireAt,
        useGift: params.useGift,
        useRent: params.useRent,
        orderType: params.orderType,
        ...(params.orderType === 'market' ? { maxSlippageBps: params.maxSlippageBps, limitTotal: params.limitTotal } : {}),
        triggerPrice: params.triggerPrice,
        triggerLimitPrice: params.triggerLimitPrice,
        trailPercent: params.trailPercent,
        referenceWindowDays: params.referenceWindowDays,
      },
      idempotencyKey: idempotencyKey ?? generateIdempotencyKey(),
    });
  }

  /**
   * Quote a market order without placing it: the route (`book`, `pmm` or `split`) and the total
   * that `orders.create({ orderType: 'market' })` would get now. It reserves nothing.
   *
   * Request the quote with `maxSlippageBps` and pass its `slippageBound` as `limitTotal` on
   * `orders.create()`: the order is then refused with `409 slippage_exceeded` when the route at
   * order time is worse than the quote plus your slippage allowance. `boundTotal` has no pool
   * slippage in it. As `limitTotal` it refuses the order after any pool price move.
   *
   * Quotes have their own rate limit, lower than other reads. Quote when you are ready to trade.
   *
   * @throws {LoftyError} `409 insufficient_liquidity` (the market cannot fill the quantity),
   * `409 trading_disabled`, `503 quote_unavailable` (try again), or `400` for an invalid field.
   *
   * @example
   * const quote = await lofty.orders.getMarketQuote({ propertyId: 'PROPERTY_ID', direction: 'buy', quantity: 2, maxSlippageBps: 100 });
   * console.log(quote.route, quote.quotedTotal);
   * await lofty.orders.create({
   *   propertyId: 'PROPERTY_ID', direction: 'buy', quantity: 2,
   *   orderType: 'market', maxSlippageBps: 100, limitTotal: quote.slippageBound,
   * });
   */
  async getMarketQuote(params: GetMarketQuoteParams): Promise<GetMarketQuoteResponse> {
    if (typeof params?.propertyId !== 'string' || !params.propertyId) {
      throw new LoftyError(400, { code: 'missing_field', message: 'propertyId is required.', field: 'propertyId' });
    }
    if (params.direction !== 'buy' && params.direction !== 'sell') {
      throw new LoftyError(400, { code: 'invalid_field', message: 'direction must be "buy" or "sell".', field: 'direction' });
    }
    const quantity = Number(params.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new LoftyError(400, { code: 'invalid_field', message: 'quantity must be a number greater than 0.', field: 'quantity' });
    }
    const bps = params.maxSlippageBps;
    if (bps !== undefined && (typeof bps !== 'number' || !Number.isInteger(bps) || bps < 0 || bps >= 10000)) {
      throw new LoftyError(400, { code: 'invalid_slippage',
        message: 'maxSlippageBps must be an integer from 0 to 9999 (100 = 1%).', field: 'maxSlippageBps' });
    }
    return this.client._request<GetMarketQuoteResponse>('GET', '/public/v1/orders/market-quote', {
      params: { propertyId: params.propertyId, direction: params.direction, quantity, maxSlippageBps: bps },
    });
  }

  /**
   * Get a single order by its ID.
   *
   * @param orderId - The order ID returned by `orders.create()`
   *
   * @example
   * const { order } = await lofty.orders.get('01J...');
   * console.log(order.state); // Includes market execution progress.
   */
  async get(orderId: string): Promise<GetOrderResponse> {
    requirePathParam(orderId, 'orderId');
    return this.client._request<GetOrderResponse>('GET', `/public/v1/orders/${encodeURIComponent(orderId)}`);
  }

  /**
   * Cancel an active order. The order must belong to your account.
   * You no longer need to provide `propertyId` — the API resolves it automatically.
   *
   * @example
   * await lofty.orders.cancel({ orderId: '01J...' });
   */
  async cancel(params: CancelOrderParams, idempotencyKey?: string): Promise<CancelOrderResponse> {
    requirePathParam(params?.orderId, 'orderId');
    return this.client._request<CancelOrderResponse>(
      'DELETE',
      `/public/v1/orders/${encodeURIComponent(params.orderId)}`,
      { idempotencyKey: idempotencyKey ?? generateIdempotencyKey() },
    );
  }

  /**
   * List your orders.
   *
   * Pass `propertyId` to filter to a single property, or `all: true` to fetch
   * all open orders across every property you hold.
   *
   * @example
   * // All open orders
   * const { orders } = await lofty.orders.list({ all: true });
   *
   * // Orders for a specific property
   * const { orders } = await lofty.orders.list({ propertyId: 'prop_123' });
   *
   * // Only active
   * const { orders } = await lofty.orders.list({ propertyId: 'prop_123', status: 'active' });
   *
   * // All your open orders, fast also for an account with a long history
   * const { orders } = await lofty.orders.list({ all: true, status: 'active' });
   *
   * // One page of your full history
   * const { orders, nextCursor } = await lofty.orders.list({ all: true, limit: 500 });
   */
  async list(params: ListOrdersParams): Promise<ListOrdersResponse> {
    if (!params.all && !params.propertyId) {
      throw new Error('Provide propertyId or set all: true');
    }
    return this.client._request<ListOrdersResponse>('GET', '/public/v1/orders', {
      params: {
        propertyId: params.propertyId,
        status: params.status,
        triggerState: params.triggerState,
        all: params.all ? 'true' : undefined,
        includeMarket: params.includeMarket ? 'true' : undefined,
        limit: params.limit,
        cursor: params.cursor,
      },
    });
  }

  /**
   * Read all your orders page by page, without one very large response. Yields one order at a
   * time. The sequence is by property, then by creation time (not newest-first across
   * properties). Requires the backend release with paged order lists.
   *
   * @example
   * for await (const order of lofty.orders.iterate({ status: 'executed' })) {
   *   console.log(order.orderId, order.price);
   * }
   */
  async* iterate(params: Omit<ListOrdersParams, 'all' | 'propertyId' | 'cursor' | 'includeMarket'> = {}): AsyncGenerator<Order, void, void> {
    let cursor: string | undefined;
    do {
      const page = await this.list({ ...params, all: true, limit: params.limit ?? 500, cursor });
      yield* page.orders;
      cursor = page.nextCursor;
    } while (cursor);
  }
}
