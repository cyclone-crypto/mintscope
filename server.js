// MintScope — Solana token due-diligence agent
// CoinGecko data is core: CoinGecko Pro onchain API when COINGECKO_API_KEY is set,
// otherwise CoinGecko's public GeckoTerminal API + CoinGecko public price API.
// Solana integration: live mainnet RPC reads (mint account + largest token accounts).
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const PORT = process.env.PORT || 4173;
const CG_KEY = process.env.COINGECKO_API_KEY || '';
const SOLANA_RPC = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
const GT = 'https://api.geckoterminal.com/api/v2';
const CG_PRO = 'https://pro-api.coingecko.com/api/v3';
const CG_PUBLIC = 'https://api.coingecko.com/api/v3';
const root = path.dirname(fileURLToPath(import.meta.url));
const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

async function getJSON(url, headers = {}) {
  const r = await fetch(url, { headers: { accept: 'application/json', ...headers }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`${r.status} ${url.split('?')[0]}`);
  return r.json();
}
async function rpc(method, params) {
  const r = await fetch(SOLANA_RPC, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(20000),
  });
  const j = await r.json();
  if (j.error) throw new Error(`Solana RPC ${method}: ${j.error.message}`);
  return j.result;
}
const num = (v) => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
// Authority state: address string = active, null = proven revoked, undefined = unknown
// (RPC read failed / not an SPL mint AND CoinGecko info missing or 'unknown').
// Unknown must never be reported as revoked or earn score points.
function authorityState(mintAcct, key, infoVal) {
  if (mintAcct) return key in mintAcct ? mintAcct[key] : undefined;
  if (infoVal === 'yes') return 'active (per CoinGecko info)';
  if (infoVal === 'no') return null;
  return undefined;
}

function scoreToken(m) {
  // MintScope's own transparent score (not a CoinGecko field). Every point is explained.
  let score = 50; const reasons = [];
  const add = (pts, why) => { score += pts; reasons.push({ pts, why }); };
  if (m.isHoneypot === 'yes') add(-30, 'CoinGecko flags this token as a honeypot — sells may be blocked');
  if (m.liquidityUsd != null) {
    if (m.liquidityUsd >= 1_000_000) add(15, 'Deep liquidity (≥ $1M reserve)');
    else if (m.liquidityUsd >= 100_000) add(8, 'Healthy liquidity (≥ $100k reserve)');
    else if (m.liquidityUsd >= 10_000) add(0, 'Thin liquidity ($10k–$100k reserve)');
    else add(-18, 'Very thin liquidity (< $10k reserve) — exit risk');
  }
  if (m.volumeLiquidityRatio != null) {
    if (m.volumeLiquidityRatio > 10) add(-10, '24h volume > 10× liquidity — churn/manipulation risk');
    else if (m.volumeLiquidityRatio >= 0.5) add(6, 'Active trading vs liquidity (0.5×–10×)');
    else add(-6, 'Low trading activity vs liquidity (< 0.5×)');
  }
  if (m.gtScore != null) {
    if (m.gtScore >= 70) add(12, `High GT Score (${m.gtScore.toFixed(1)})`);
    else if (m.gtScore >= 40) add(4, `Mid GT Score (${m.gtScore.toFixed(1)})`);
    else add(-12, `Low GT Score (${m.gtScore.toFixed(1)})`);
  }
  if (m.top10HolderPct != null) {
    if (m.top10HolderPct >= 80) add(-16, `Top 10 holders control ${m.top10HolderPct.toFixed(1)}% of supply`);
    else if (m.top10HolderPct >= 50) add(-7, `Top 10 holders control ${m.top10HolderPct.toFixed(1)}% of supply`);
    else add(7, `Holder distribution is dispersed (top 10 = ${m.top10HolderPct.toFixed(1)}%)`);
  }
  if (m.mintAuthority) add(-8, 'Mint authority still active — supply can be inflated');
  else if (m.mintAuthority === null) add(6, 'Mint authority revoked');
  if (m.freezeAuthority) add(-6, 'Freeze authority still active — balances can be frozen');
  else if (m.freezeAuthority === null) add(4, 'Freeze authority revoked');
  if (m.holderCount != null) {
    if (m.holderCount >= 10000) add(8, `${m.holderCount.toLocaleString()} holders`);
    else if (m.holderCount < 100) add(-8, `Only ${m.holderCount} holders`);
  }
  if (m.poolAgeDays != null && m.poolAgeDays < 1) add(-8, 'Oldest tracked pool is under 24h old');
  if (m.buySellRatio24h != null && (m.buySellRatio24h > 4 || m.buySellRatio24h < 0.25))
    add(-6, `Lopsided 24h flow (buy/sell = ${m.buySellRatio24h.toFixed(2)})`);
  score = Math.max(0, Math.min(100, Math.round(score)));
  const verdict = score >= 70 ? 'INVESTIGATE FURTHER' : score >= 45 ? 'WATCH — RISKS PRESENT' : 'AVOID UNTIL PROVEN';
  return { score, verdict, reasons };
}

async function investigate(mint) {
  const started = new Date().toISOString();
  const evidence = []; const trace = [];
  const step = (name, source, ok, detail) => trace.push({ name, source, ok, detail });
  const ev = (label, value, source) => evidence.push({ label, value, source, at: new Date().toISOString() });

  // Step 1 — CoinGecko onchain token + top pools (Pro if key, else GeckoTerminal public)
  let token, pools = [], dataMode;
  if (CG_KEY) {
    try {
      const j = await getJSON(`${CG_PRO}/onchain/networks/solana/tokens/${mint}?include=top_pools`, { 'x-cg-pro-api-key': CG_KEY });
      token = j.data.attributes; pools = (j.included || []).filter((x) => x.type === 'pool');
      dataMode = 'CoinGecko Pro onchain API (Analyst key)';
      step('Fetch token + top pools', 'CoinGecko Pro /onchain/networks/solana/tokens/{mint}', true, token.symbol);
    } catch (e) { step('Fetch token + top pools (Pro)', 'CoinGecko Pro', false, e.message); }
  }
  if (!token) {
    const j = await getJSON(`${GT}/networks/solana/tokens/${mint}?include=top_pools`);
    token = j.data.attributes; pools = (j.included || []).filter((x) => x.type === 'pool');
    dataMode = CG_KEY ? 'GeckoTerminal public API (Pro call failed, fell back)' : 'GeckoTerminal public API (add COINGECKO_API_KEY for CoinGecko Pro)';
    step('Fetch token + top pools', 'GeckoTerminal /networks/solana/tokens/{mint}', true, token.symbol);
  }

  // Step 2 — CoinGecko token info: GT score, holders, authorities, honeypot flag
  let info = null;
  try {
    const base = CG_KEY ? `${CG_PRO}/onchain/networks/solana/tokens/${mint}/info` : `${GT}/networks/solana/tokens/${mint}/info`;
    const j = await getJSON(base, CG_KEY ? { 'x-cg-pro-api-key': CG_KEY } : {});
    info = j.data.attributes;
    step('Fetch safety info (GT Score, holders, authorities)', base.split('/api/')[1] || base, true, `GT ${info.gt_score?.toFixed?.(1) ?? 'n/a'}`);
  } catch (e) { step('Fetch safety info', 'CoinGecko token info', false, e.message); }

  // Step 3 — Solana mainnet RPC: mint account + largest holders (ground truth)
  let mintAcct = null, largest = null, slot = null;
  try {
    const acct = await rpc('getAccountInfo', [mint, { encoding: 'jsonParsed' }]);
    slot = acct?.context?.slot ?? null;
    mintAcct = acct?.value?.data?.parsed?.info ?? null;
    step('Read mint account', `Solana RPC getAccountInfo (slot ${slot})`, true,
      mintAcct ? `decimals ${mintAcct.decimals}, supply ${mintAcct.supply}` : 'not an SPL mint account');
  } catch (e) { step('Read mint account', 'Solana RPC getAccountInfo', false, e.message); }
  try {
    const big = await rpc('getTokenLargestAccounts', [mint]);
    largest = big?.value ?? null;
    step('Read largest holders', 'Solana RPC getTokenLargestAccounts', true, `${largest?.length ?? 0} accounts`);
  } catch (e) { step('Read largest holders', 'Solana RPC getTokenLargestAccounts', false, e.message + ' (holder % still from CoinGecko info)'); }

  // Step 4 — CoinGecko coin price cross-check when the token maps to a listed coin
  let cgPrice = null;
  if (token.coingecko_coin_id) {
    try {
      const j = await getJSON(`${CG_PUBLIC}/simple/price?ids=${encodeURIComponent(token.coingecko_coin_id)}&vs_currencies=usd&include_24hr_change=true&include_market_cap=true`);
      cgPrice = j[token.coingecko_coin_id] || null;
      step('Cross-check listed-coin price', 'CoinGecko /simple/price', true, token.coingecko_coin_id);
    } catch (e) { step('Cross-check listed-coin price', 'CoinGecko /simple/price', false, e.message); }
  }

  const poolAttrs = pools.map((p) => p.attributes);
  const sumTx = (k) => poolAttrs.reduce((a, p) => a + (p.transactions?.h24?.[k] || 0), 0);
  const buys = sumTx('buys'), sells = sumTx('sells');
  const oldestPool = poolAttrs.map((p) => p.pool_created_at).filter(Boolean).sort()[0] || null;
  const supply = mintAcct ? Number(mintAcct.supply) / 10 ** mintAcct.decimals : num(token.normalized_total_supply);
  const topAccounts = (largest || []).map((a) => ({ address: a.address, amount: a.uiAmount, pct: supply > 0 && Number.isFinite(a.uiAmount) ? (a.uiAmount / supply) * 100 : null }));

  const metrics = {
    priceUsd: num(token.price_usd),
    liquidityUsd: num(token.total_reserve_in_usd),
    volume24hUsd: num(token.volume_usd?.h24),
    fdvUsd: num(token.fdv_usd),
    marketCapUsd: num(token.market_cap_usd),
    gtScore: num(info?.gt_score),
    isHoneypot: ['yes','no'].includes(info?.is_honeypot) ? info.is_honeypot : 'unknown',
    holderCount: num(info?.holders?.count),
    top10HolderPct: num(info?.holders?.distribution_percentage?.top_10),
    mintAuthority: authorityState(mintAcct, 'mintAuthority', info?.mint_authority),
    freezeAuthority: authorityState(mintAcct, 'freezeAuthority', info?.freeze_authority),
    poolCount: poolAttrs.length,
    poolAgeDays: oldestPool ? (Date.now() - Date.parse(oldestPool)) / 86400000 : null,
    buys24h: buys, sells24h: sells,
    buySellRatio24h: sells > 0 ? buys / sells : null,
  };
  metrics.volumeLiquidityRatio = metrics.liquidityUsd > 0 && metrics.volume24hUsd != null
    ? metrics.volume24hUsd / metrics.liquidityUsd : null;

  const { score, verdict, reasons } = scoreToken(metrics);
  step('Score risk from evidence', 'MintScope scoring (transparent, listed below)', true, `${score}/100 — ${verdict}`);

  ev('Price (USD)', metrics.priceUsd, 'CoinGecko onchain token_price / token');
  ev('Liquidity reserve (USD)', metrics.liquidityUsd, 'CoinGecko onchain total_reserve_in_usd');
  ev('24h volume (USD)', metrics.volume24hUsd, 'CoinGecko onchain volume_usd.h24');
  ev('GT Score', metrics.gtScore, 'CoinGecko token info gt_score');
  ev('Honeypot flag', metrics.isHoneypot, 'CoinGecko token info is_honeypot');
  ev('Holders', metrics.holderCount, 'CoinGecko token info holders.count');
  ev('Top-10 holder %', metrics.top10HolderPct, 'CoinGecko token info holders.distribution_percentage');
  ev('Mint authority', metrics.mintAuthority === null ? 'revoked' : metrics.mintAuthority ?? 'unknown',
    mintAcct ? 'Solana RPC getAccountInfo (mint)' : 'CoinGecko token info mint_authority');
  ev('Freeze authority', metrics.freezeAuthority === null ? 'revoked' : metrics.freezeAuthority ?? 'unknown',
    mintAcct ? 'Solana RPC getAccountInfo (mint)' : 'CoinGecko token info freeze_authority');
  ev('24h buys / sells (top pools)', `${buys} / ${sells}`, 'CoinGecko onchain pool transactions.h24');
  if (cgPrice) ev('CoinGecko listed price (USD)', cgPrice.usd, 'CoinGecko /simple/price');

  return {
    mint, started, dataMode, slot,
    token: { name: token.name, symbol: token.symbol, image: token.image_url, coingeckoId: token.coingecko_coin_id },
    metrics, score, verdict, reasons, trace, evidence,
    pools: poolAttrs.slice(0, 5).map((p) => ({
      name: p.name, address: p.address, createdAt: p.pool_created_at,
      reserveUsd: num(p.reserve_in_usd), volume24hUsd: num(p.volume_usd?.h24),
      priceChange24h: num(p.price_change_percentage?.h24),
    })),
    topAccounts: topAccounts.slice(0, 5),
    attribution: 'Data by CoinGecko API · Solana mainnet RPC',
    disclaimer: 'MintScope score is computed by this app from the evidence above; it is not a CoinGecko field and not financial advice.',
  };
}

async function scout(minLiquidity = 5000, maxAgeHours = 72) {
  // new_pools page 1 is only the newest ~20 pools (about a minute of launches),
  // so it can never surface pools hours old. Scan the volume-sorted pool list
  // instead: young pools holding real liquidity rank there. Label the scan
  // size honestly — this is a sample of active pools, not every new pool.
  const seen = new Set(); const all = [];
  for (let page = 1; page <= 5; page++) {
    if (page > 1) await new Promise((r) => setTimeout(r, 700)); // public-API rate limit
    let j;
    try { j = await getJSON(`${GT}/networks/solana/pools?page=${page}&sort=h24_volume_usd_desc`); }
    catch (e) { if (page === 1) throw e; break; } // partial scan still useful
    for (const p of j.data || []) {
      if (seen.has(p.attributes.address)) continue;
      seen.add(p.attributes.address); all.push(p);
    }
  }
  const now = Date.now();
  const rows = all.map((p) => {
    const a = p.attributes;
    const baseMint = p.relationships?.base_token?.data?.id?.replace(/^solana_/, '') || null;
    return {
      name: a.name, pool: a.address, baseMint,
      createdAt: a.pool_created_at,
      ageHours: (now - Date.parse(a.pool_created_at)) / 3600000,
      reserveUsd: num(a.reserve_in_usd), volume24hUsd: num(a.volume_usd?.h24),
      fdvUsd: num(a.fdv_usd), priceChange1h: num(a.price_change_percentage?.h1),
      buys1h: a.transactions?.h1?.buys ?? null, sells1h: a.transactions?.h1?.sells ?? null,
    };
  }).filter((r) => r.reserveUsd != null && r.reserveUsd >= minLiquidity && r.ageHours >= 0 && r.ageHours <= maxAgeHours)
    .sort((a, b) => b.reserveUsd - a.reserveUsd);
  return { fetchedAt: new Date().toISOString(), filters: { minLiquidity, maxAgeHours }, scanned: all.length, count: rows.length, rows,
    attribution: 'Data by CoinGecko API (GeckoTerminal pools, 24h-volume sorted)' };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const json = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
  try {
    if (url.pathname === '/api/health') return json(200, { ok: true, mode: CG_KEY ? 'coingecko-pro' : 'geckoterminal-public' });
    if (url.pathname === '/api/investigate') {
      const mint = url.searchParams.get('mint') || '';
      if (!MINT_RE.test(mint)) return json(400, { error: 'Enter a valid Solana mint address (base58, 32–44 chars).' });
      return json(200, await investigate(mint));
    }
    if (url.pathname === '/api/scout') {
      const minLiquidity = url.searchParams.has('minLiquidity') ? Number(url.searchParams.get('minLiquidity')) : 5000;
      const maxAgeHours = url.searchParams.has('maxAgeHours') ? Number(url.searchParams.get('maxAgeHours')) : 72;
      if (!Number.isFinite(minLiquidity) || minLiquidity < 0 || !Number.isFinite(maxAgeHours) || maxAgeHours <= 0)
        return json(400, { error: 'minLiquidity must be a number ≥ 0 and maxAgeHours a number > 0.' });
      return json(200, await scout(minLiquidity, maxAgeHours));
    }
    let pathname;
    try { pathname = decodeURIComponent(url.pathname); } catch { return json(400, { error: 'bad request' }); }
    if (pathname === '/') pathname = '/index.html';
    const publicDir = path.join(root, 'public');
    const file = path.resolve(publicDir, '.' + pathname);
    if (file !== publicDir && !file.startsWith(publicDir + path.sep)) return json(403, { error: 'forbidden' });
    let body;
    try { body = await readFile(file); } catch { return json(404, { error: 'not found' }); }
    res.writeHead(200, { 'content-type': file.endsWith('.html') ? 'text/html' : file.endsWith('.js') ? 'text/javascript' : file.endsWith('.png') ? 'image/png' : 'application/octet-stream' });
    return res.end(body);
  } catch (e) {
    return json(502, { error: e.message });
  }
});
server.listen(PORT, () => console.log(`MintScope on http://localhost:${PORT} (${CG_KEY ? 'CoinGecko Pro' : 'public data mode'})`));
