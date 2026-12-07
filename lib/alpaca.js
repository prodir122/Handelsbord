'use strict';
// Klient för Alpaca. Adressen till handels-API:t är HÅRDKODAD till paper-kontot,
// så appen kan inte lägga riktiga order av misstag.
const PAPER_BASE = 'https://paper-api.alpaca.markets';
const DATA_BASE = 'https://data.alpaca.markets';

class Alpaca {
  constructor(key, secret, fetchImpl = fetch) {
    this.key = key; this.secret = secret; this.f = fetchImpl; this.minGap = 350;
  }
  async req(base, path, { method = 'GET', body, query } = {}) {
    const url = new URL(base + path);
    if (query) for (const [k, v] of Object.entries(query)) if (v !== undefined) url.searchParams.set(k, v);
    // Max ca 3 anrop/sekund (gratiskontot tillåter 200/minut) och nytt försök vid 429.
    for (let attempt = 0; ; attempt++) {
      const wait = this.minGap - (Date.now() - (this.last || 0));
      if (wait > 0) await new Promise(r => setTimeout(r, wait));
      this.last = Date.now();
      const res = await this.f(url.toString(), {
        method,
        headers: { 'APCA-API-KEY-ID': this.key, 'APCA-API-SECRET-KEY': this.secret, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (res.status === 429 && attempt < 6) {
        const ra = Number(res.headers && res.headers.get && res.headers.get('retry-after'));
        await new Promise(r => setTimeout(r, (ra > 0 ? ra : 5 * (attempt + 1)) * 1000));
        continue;
      }
      const text = await res.text();
      let json; try { json = text ? JSON.parse(text) : null; } catch { json = text; }
      if (!res.ok) throw new Error(`Alpaca ${res.status}: ${json && json.message ? json.message : text}`);
      return json;
    }
  }
  account() { return this.req(PAPER_BASE, '/v2/account'); }
  positions() { return this.req(PAPER_BASE, '/v2/positions'); }
  orders() { return this.req(PAPER_BASE, '/v2/orders', { query: { status: 'open', limit: 50, nested: 'true' } }); }
  cancelOrder(id) { return this.req(PAPER_BASE, '/v2/orders/' + encodeURIComponent(id), { method: 'DELETE' }); }

  async symbols() {
    const assets = await this.req(PAPER_BASE, '/v2/assets', { query: { status: 'active', asset_class: 'us_equity' } });
    return assets
      .filter(a => a.tradable && ['NYSE', 'NASDAQ', 'ARCA', 'AMEX'].includes(a.exchange) && /^[A-Z]{1,5}$/.test(a.symbol))
      .map(a => a.symbol);
  }

  // Returnerar { SYMBOL: [{t,o,h,l,c,v}, ...] } äldst först. Hanterar sidindelning.
  async bars(symbols, timeframe, { start, end, limit = 10000 } = {}) {
    const out = {};
    let token;
    do {
      const r = await this.req(DATA_BASE, '/v2/stocks/bars', {
        query: {
          symbols: symbols.join(','), timeframe, start, end, limit,
          feed: 'iex', adjustment: 'split', sort: 'asc', page_token: token,
        },
      });
      for (const [s, arr] of Object.entries(r.bars || {})) (out[s] ||= []).push(...arr);
      token = r.next_page_token;
    } while (token);
    return out;
  }

  // Senaste pris, bud och utbud. Gratiskontot ger IEX-data i realtid (ett enskilt börsflöde, kan avvika något från det samlade priset).
  async snapshot(symbol) {
    const r = await this.req(DATA_BASE, '/v2/stocks/snapshots', { query: { symbols: symbol, feed: 'iex' } });
    const s = r[symbol] || (r.snapshots && r.snapshots[symbol]);
    if (!s) throw new Error('Hittade inget pris för ' + symbol);
    return {
      symbol,
      price: s.latestTrade ? s.latestTrade.p : null,
      tradeTime: s.latestTrade ? s.latestTrade.t : null,
      bid: s.latestQuote ? s.latestQuote.bp : null,
      ask: s.latestQuote ? s.latestQuote.ap : null,
      prevClose: s.prevDailyBar ? s.prevDailyBar.c : null,
    };
  }

  // Köp med bracket-order: marknadsorder + take profit + stop loss. Endast long, endast paper.
  placeBracketBuy({ symbol, qty, target, stop }) {
    return this.req(PAPER_BASE, '/v2/orders', {
      method: 'POST',
      body: {
        symbol, qty: String(qty), side: 'buy', type: 'market', time_in_force: 'day',
        order_class: 'bracket',
        take_profit: { limit_price: Number(target).toFixed(2) },
        stop_loss: { stop_price: Number(stop).toFixed(2) },
      },
    });
  }
}

module.exports = { Alpaca, PAPER_BASE, DATA_BASE };
