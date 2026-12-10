import type { LoftyClient } from '../client';
import { requirePathParam } from '../errors';
import type {
  ListPropertiesParams,
  ListPropertiesResponse,
  GetPropertyResponse,
  GetOrderBookResponse,
  GetPropertyTradesParams,
  GetPropertyTradesResponse,
} from '../types';

export class PropertiesResource {
  constructor(private readonly client: LoftyClient) {}

  /**
   * List all properties available on the Lofty marketplace.
   *
   * @example
   * const { result } = await lofty.properties.list({ pageSize: 20 });
   */
  async list(params: ListPropertiesParams = {}): Promise<ListPropertiesResponse> {
    return this.client._request<ListPropertiesResponse>('GET', '/public/v1/properties', {
      params: {
        page: params.page,
        pageSize: params.pageSize,
        location: params.location,
        propertyType: params.propertyType,
        minPry: params.minPry,
        minPan: params.minPan,
        managerId: params.managerId,
      },
    });
  }

  /**
   * Get details for a single property.
   *
   * @param propertyId - The Lofty property ID
   */
  async get(propertyId: string): Promise<GetPropertyResponse> {
    requirePathParam(propertyId, 'propertyId');
    return this.client._request<GetPropertyResponse>('GET', `/public/v1/properties/${encodeURIComponent(propertyId)}`);
  }

  /**
   * Get the current order book for a property.
   * Returns bids (buy orders) and asks (sell orders) aggregated by price level.
   *
   * @param propertyId - The Lofty property ID
   *
   * @example
   * const { orderbook } = await lofty.properties.getOrderBook('prop_123');
   * console.log('Best bid:', orderbook.bids[0]?.price);
   * console.log('Best ask:', orderbook.asks[0]?.price);
   */
  async getOrderBook(propertyId: string): Promise<GetOrderBookResponse> {
    requirePathParam(propertyId, 'propertyId');
    return this.client._request<GetOrderBookResponse>('GET', `/public/v1/properties/${encodeURIComponent(propertyId)}/orderbook`);
  }

  /**
   * Get the trade history and market info for a property. The history covers both markets
   * (USDC from before USDL, and USDL); each trade says which in `settlementCurrency`. The
   * bid, ask and availability are those of your account's own order book.
   *
   * @param propertyId - The Lofty property ID
   * @param params - `settlementCurrency` to get the trades of one market only
   */
  async getTrades(propertyId: string, params: GetPropertyTradesParams = {}): Promise<GetPropertyTradesResponse> {
    requirePathParam(propertyId, 'propertyId');
    return this.client._request<GetPropertyTradesResponse>('GET', `/public/v1/properties/${encodeURIComponent(propertyId)}/trades`, {
      params: { settlementCurrency: params.settlementCurrency },
    });
  }
}
