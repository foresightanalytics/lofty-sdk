import type { AccountTrade, GetAccountTradesResponse, GetPropertyTradesResponse, PropertyTrade, Trade } from './types';

// Compile-time consumer checks only. This file is intentionally absent from src/index.ts,
// so tsc checks it while the package entry point never bundles it.
// The two trade lists have different shapes. They were once declared under one name and merged.
declare const market: GetPropertyTradesResponse;
declare const mine: GetAccountTradesResponse;

const marketTrade: PropertyTrade = market.recentTrades[0];
const ownTrade: AccountTrade = mine.trades[0];
const deprecatedName: Trade = ownTrade;

// @ts-expect-error A property trade has no tradeId.
void marketTrade.tradeId;
// @ts-expect-error The account list has no market summary.
void mine.bestBid;
// @ts-expect-error The property list has no `trades` array.
void market.trades;

void [marketTrade.settlementCurrency, ownTrade.venue, ownTrade.orderId, deprecatedName];
