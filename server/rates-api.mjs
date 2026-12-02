// Daily reference rates (ECB, via Frankfurter) expressed as "1 foreign unit = N CNY" in integer micros,
// the same unit the ledger stores. A reference only: the ledger keeps whatever rate the traveller confirms.
const TTL = 6 * 60 * 60 * 1000, STALE_LIMIT = 7 * 24 * 60 * 60 * 1000;
const SYMBOLS = ['USD','EUR','GBP','ISK','JPY','KRW','HKD','THB','SGD','AUD','NZD','CAD','CHF','NOK','SEK','DKK','MYR','IDR'];
const SOURCES = ['https://api.frankfurter.dev/v1/latest', 'https://api.frankfurter.app/latest'];

export function normalizeRates(raw) {
  if (raw?.base !== 'CNY' || typeof raw.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.date) || !raw.rates || typeof raw.rates !== 'object') throw new Error('Invalid rates response');
  const rates = {};
  for (const code of SYMBOLS) {
    const perCny = raw.rates[code];
    if (typeof perCny !== 'number' || !Number.isFinite(perCny) || perCny <= 0) continue;
    const micros = Math.round(1000000 / perCny);
    if (micros > 0 && Number.isSafeInteger(micros)) rates[code] = micros;
  }
  if (!Object.keys(rates).length) throw new Error('No usable rates');
  return {date: raw.date, rates};
}

export function makeRatesApi({fetchImpl = fetch, now = () => Date.now()} = {}) {
  let cached = null, pending = null;
  const json = (data, status = 200) => new Response(JSON.stringify(data), {status, headers: {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': status === 200 && !data.stale ? 'public, max-age=3600' : 'no-store', 'X-Content-Type-Options': 'nosniff'}});
  return async request => {
    if (request.method !== 'GET') return new Response(null, {status: 405, headers: {Allow: 'GET', 'Cache-Control': 'no-store'}});
    if (cached && now() - Date.parse(cached.fetchedAt) < TTL) return json({...cached, stale: false});
    try {
      pending ||= (async () => {
        let lastError;
        for (const source of SOURCES) {
          try {
            const url = new URL(source); url.search = new URLSearchParams({base: 'CNY', symbols: SYMBOLS.join(',')}).toString();
            const response = await fetchImpl(url, {signal: AbortSignal.timeout(8000), headers: {Accept: 'application/json'}});
            if (!response.ok) throw new Error('Rates provider unavailable');
            cached = {...normalizeRates(await response.json()), source: 'ECB 参考汇率 · Frankfurter', fetchedAt: new Date(now()).toISOString()};
            return cached;
          } catch (error) { lastError = error; }
        }
        throw lastError;
      })();
      pending.then(() => { pending = null; }, () => { pending = null; });
      return json({...await pending, stale: false});
    } catch {
      if (cached && now() - Date.parse(cached.fetchedAt) <= STALE_LIMIT) return json({...cached, stale: true});
      return json({error: '参考汇率暂时无法获取，请手动填写'}, 503);
    }
  };
}
