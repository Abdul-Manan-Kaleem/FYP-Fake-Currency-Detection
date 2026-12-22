/**
 * Daily currency rates with PKR as the base (server side).
 *
 * Sources (free, no key):
 *  1. fawazahmed0 currency-api on jsDelivr (latest + one file per day, used for history)
 *  2. the same data on Cloudflare Pages (mirror)
 *  3. open.er-api.com (latest only, fallback)
 * Results are cached in memory (latest: 1 hour; a past day never changes). If every
 * source fails, the last good answer is served and marked stale.
 */

export const CURRENCIES = [
  { code: 'USD', name: 'US Dollar', flag: '🇺🇸' },
  { code: 'EUR', name: 'Euro', flag: '🇪🇺' },
  { code: 'GBP', name: 'British Pound', flag: '🇬🇧' },
  { code: 'AED', name: 'UAE Dirham', flag: '🇦🇪' },
  { code: 'SAR', name: 'Saudi Riyal', flag: '🇸🇦' },
  { code: 'CAD', name: 'Canadian Dollar', flag: '🇨🇦' },
  { code: 'AUD', name: 'Australian Dollar', flag: '🇦🇺' },
  { code: 'CNY', name: 'Chinese Yuan', flag: '🇨🇳' },
] as const;

export type CurrencyCode = (typeof CURRENCIES)[number]['code'];
export const CODES = CURRENCIES.map((c) => c.code) as CurrencyCode[];

/** One day: how many units of each currency 1 PKR buys. */
interface Day {
  date: string; // YYYY-MM-DD
  perPkr: Record<CurrencyCode, number>;
  source: string;
}

export interface RateRow {
  code: CurrencyCode;
  name: string;
  flag: string;
  /** PKR for 1 unit of the currency (e.g. 1 USD = 280.5 PKR). */
  pkrPerUnit: number;
  /** Units of the currency for 1 PKR. */
  perPkr: number;
  /** Change of pkrPerUnit against the previous day, in percent (null if unknown). */
  change24hPct: number | null;
}

export interface LatestRates {
  base: 'PKR';
  date: string;
  previousDate: string | null;
  fetchedAt: string; // ISO time this server fetched the data
  source: string;
  stale: boolean;
  rates: RateRow[];
}

export interface HistoryPoint {
  date: string;
  values: Partial<Record<CurrencyCode, number>>; // PKR per unit
}

const TTL_LATEST_MS = 60 * 60 * 1000;
const cache = new Map<string, { at: number; day: Day }>();
let lastGoodLatest: LatestRates | null = null;

function pick(obj: Record<string, number>, lower: boolean): Record<CurrencyCode, number> | null {
  const out = {} as Record<CurrencyCode, number>;
  for (const c of CODES) {
    const v = obj[lower ? c.toLowerCase() : c];
    if (typeof v !== 'number' || !(v > 0)) return null;
    out[c] = v;
  }
  return out;
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

/** One day's rates ('latest' or YYYY-MM-DD), trying each source in turn. */
async function fetchDay(date: 'latest' | string): Promise<Day> {
  const hit = cache.get(date);
  if (hit && (date !== 'latest' || Date.now() - hit.at < TTL_LATEST_MS)) return hit.day;

  const errors: string[] = [];
  const tag = date === 'latest' ? 'latest' : date;
  const fawaz = [
    { url: `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${tag}/v1/currencies/pkr.json`, name: 'currency-api (jsDelivr)' },
    { url: `https://${tag}.currency-api.pages.dev/v1/currencies/pkr.json`, name: 'currency-api (Cloudflare)' },
  ];
  for (const s of fawaz) {
    try {
      const j = (await getJson(s.url)) as { date: string; pkr: Record<string, number> };
      const perPkr = pick(j.pkr, true);
      if (perPkr) {
        const day = { date: j.date, perPkr, source: s.name };
        cache.set(date, { at: Date.now(), day });
        if (date === 'latest') cache.set(j.date, { at: Date.now(), day });
        return day;
      }
      errors.push(`${s.name}: missing currencies`);
    } catch (e) {
      errors.push(String(e));
    }
  }
  if (date === 'latest') {
    try {
      const j = (await getJson('https://open.er-api.com/v6/latest/PKR')) as {
        result: string;
        rates: Record<string, number>;
        time_last_update_unix: number;
      };
      const perPkr = j.result === 'success' ? pick(j.rates, false) : null;
      if (perPkr) {
        const d = new Date(j.time_last_update_unix * 1000).toISOString().slice(0, 10);
        const day = { date: d, perPkr, source: 'open.er-api.com' };
        cache.set('latest', { at: Date.now(), day });
        return day;
      }
    } catch (e) {
      errors.push(String(e));
    }
  }
  throw new Error(`No rate source answered for ${date}: ${errors.join('; ')}`);
}

function shiftDate(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Latest rates with the 24-hour change. */
export async function getLatest(): Promise<LatestRates> {
  try {
    const today = await fetchDay('latest');
    let prev: Day | null = null;
    try {
      prev = await fetchDay(shiftDate(today.date, -1));
    } catch {
      prev = null;
    }
    const rates: RateRow[] = CURRENCIES.map((c) => {
      const perPkr = today.perPkr[c.code];
      const pkrPerUnit = 1 / perPkr;
      const before = prev ? 1 / prev.perPkr[c.code] : null;
      return {
        code: c.code,
        name: c.name,
        flag: c.flag,
        pkrPerUnit,
        perPkr,
        change24hPct: before ? ((pkrPerUnit - before) / before) * 100 : null,
      };
    });
    const out: LatestRates = {
      base: 'PKR',
      date: today.date,
      previousDate: prev?.date ?? null,
      fetchedAt: new Date(cache.get('latest')?.at ?? Date.now()).toISOString(),
      source: today.source,
      stale: false,
      rates,
    };
    lastGoodLatest = out;
    return out;
  } catch (e) {
    if (lastGoodLatest) return { ...lastGoodLatest, stale: true };
    throw e;
  }
}

/** PKR per unit for each of the last [days] days (oldest first). Missing days are skipped. */
export async function getHistory(days: number): Promise<HistoryPoint[]> {
  const n = Math.max(2, Math.min(60, Math.round(days)));
  const latest = await fetchDay('latest');
  const dates = Array.from({ length: n }, (_, i) => shiftDate(latest.date, i - (n - 1)));
  const results = await Promise.all(
    dates.map((d) => (d === latest.date ? Promise.resolve(latest) : fetchDay(d).catch(() => null))),
  );
  return results
    .filter((d): d is Day => d !== null)
    .map((d) => ({
      date: d.date,
      values: Object.fromEntries(CODES.map((c) => [c, 1 / d.perPkr[c]])) as Partial<Record<CurrencyCode, number>>,
    }));
}
