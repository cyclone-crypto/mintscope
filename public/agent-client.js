// MintScope static-demo client: same investigation as server.js, run in-browser
// against CoinGecko's public GeckoTerminal API + a CORS-enabled Solana RPC.
// Used automatically when no MintScope server is present (e.g. GitHub Pages).
// No API key is ever embedded here; the Analyst key stays server-side in .env.
const GT = 'https://api.geckoterminal.com/api/v2';
const RPC = 'https://solana-rpc.publicnode.com';
const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const num = v => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
// Authority state: address string = active, null = proven revoked, undefined = unknown
// (RPC read failed / not an SPL mint AND CoinGecko info missing or 'unknown').
// Unknown must never be reported as revoked or earn score points.
function authorityState(mintAcct, key, infoVal) {
  if (mintAcct) return key in mintAcct ? mintAcct[key] : undefined;
  if (infoVal === 'yes') return 'active (per CoinGecko info)';
  if (infoVal === 'no') return null;
  return undefined;
}
async function getJSON(url) {
  const r = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(r.status + ' ' + url.split('?')[0]);
  return r.json();
}
async function rpc(method, params) {
  const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(20000) });
  const j = await r.json();
  if (j.error) throw new Error('Solana RPC ' + method + ': ' + j.error.message);
  return j.result;
}
function scoreToken(m) {
  let score = 50; const reasons = [];
  const add = (pts, why) => { score += pts; reasons.push({ pts, why }); };
  if (m.isHoneypot === 'yes') add(-30, 'CoinGecko flags this token as a honeypot — sells may be blocked');
  if (m.liquidityUsd != null) {
    if (m.liquidityUsd >= 1e6) add(15, 'Deep liquidity (≥ $1M reserve)');
    else if (m.liquidityUsd >= 1e5) add(8, 'Healthy liquidity (≥ $100k reserve)');
    else if (m.liquidityUsd >= 1e4) add(0, 'Thin liquidity ($10k–$100k reserve)');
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
async function investigateClient(mint) {
  if (!MINT_RE.test(mint || '')) throw new Error('Enter a valid Solana mint address (base58, 32–44 chars).');
  const evidence = [], trace = [];
  const step = (name, source, ok, detail) => trace.push({ name, source, ok, detail });
  const ev = (label, value, source) => evidence.push({ label, value, source });
  const j = await getJSON(`${GT}/networks/solana/tokens/${mint}?include=top_pools`);
  const token = j.data.attributes;
  const pools = (j.included || []).filter(x => x.type === 'pool');
  step('Fetch token + top pools', 'GeckoTerminal /networks/solana/tokens/{mint}', true, token.symbol);
  let info = null;
  try {
    info = (await getJSON(`${GT}/networks/solana/tokens/${mint}/info`)).data.attributes;
    step('Fetch safety info (GT Score, holders, authorities)', 'GeckoTerminal token info', true, `GT ${info.gt_score?.toFixed?.(1) ?? 'n/a'}`);
  } catch (e) { step('Fetch safety info', 'CoinGecko token info', false, e.message); }
  let mintAcct = null, largest = null, slot = null;
  try {
    const acct = await rpc('getAccountInfo', [mint, { encoding: 'jsonParsed' }]);
    slot = acct?.context?.slot ?? null;
    mintAcct = acct?.value?.data?.parsed?.info ?? null;
    step('Read mint account', `Solana RPC getAccountInfo (slot ${slot})`, true,
      mintAcct ? `decimals ${mintAcct.decimals}, supply ${mintAcct.supply}` : 'not an SPL mint account');
  } catch (e) { step('Read mint account', 'Solana RPC getAccountInfo', false, e.message); }
  try {
    largest = (await rpc('getTokenLargestAccounts', [mint]))?.value ?? null;
    step('Read largest holders', 'Solana RPC getTokenLargestAccounts', true, `${largest?.length ?? 0} accounts`);
  } catch (e) { step('Read largest holders', 'Solana RPC getTokenLargestAccounts', false, e.message + ' (holder % still from CoinGecko info)'); }
  const poolAttrs = pools.map(p => p.attributes);
  const sumTx = k => poolAttrs.reduce((a, p) => a + (p.transactions?.h24?.[k] || 0), 0);
  const buys = sumTx('buys'), sells = sumTx('sells');
  const oldestPool = poolAttrs.map(p => p.pool_created_at).filter(Boolean).sort()[0] || null;
  const supply = mintAcct ? Number(mintAcct.supply) / 10 ** mintAcct.decimals : num(token.normalized_total_supply);
  const metrics = {
    priceUsd: num(token.price_usd), liquidityUsd: num(token.total_reserve_in_usd),
    volume24hUsd: num(token.volume_usd?.h24), fdvUsd: num(token.fdv_usd),
    gtScore: num(info?.gt_score),
    isHoneypot: ['yes','no'].includes(info?.is_honeypot) ? info.is_honeypot : 'unknown', holderCount: num(info?.holders?.count),
    top10HolderPct: num(info?.holders?.distribution_percentage?.top_10),
    mintAuthority: authorityState(mintAcct, 'mintAuthority', info?.mint_authority),
    freezeAuthority: authorityState(mintAcct, 'freezeAuthority', info?.freeze_authority),
    poolAgeDays: oldestPool ? (Date.now() - Date.parse(oldestPool)) / 86400000 : null,
    buys24h: buys, sells24h: sells, buySellRatio24h: sells > 0 ? buys / sells : null,
  };
  metrics.volumeLiquidityRatio = metrics.liquidityUsd > 0 && metrics.volume24hUsd != null
    ? metrics.volume24hUsd / metrics.liquidityUsd : null;
  const { score, verdict, reasons } = scoreToken(metrics);
  step('Score risk from evidence', 'MintScope scoring (transparent, listed below)', true, `${score}/100 — ${verdict}`);
  ev('Price (USD)', metrics.priceUsd, 'CoinGecko onchain token');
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
  return { mint, dataMode: 'Static demo — GeckoTerminal public API + Solana RPC in your browser (no key embedded)',
    slot, token: { name: token.name, symbol: token.symbol }, metrics, score, verdict, reasons, trace, evidence,
    pools: poolAttrs.slice(0, 5).map(p => ({ name: p.name, address: p.address,
      reserveUsd: num(p.reserve_in_usd), volume24hUsd: num(p.volume_usd?.h24),
      priceChange24h: num(p.price_change_percentage?.h24) })),
    topAccounts: (largest || []).slice(0, 5).map(a => ({ address: a.address, pct: supply > 0 && Number.isFinite(a.uiAmount) ? (a.uiAmount / supply) * 100 : null })),
    attribution: 'Data by CoinGecko API · Solana mainnet RPC',
    disclaimer: 'MintScope score is computed by this app from the evidence above; it is not a CoinGecko field and not financial advice.' };
}
async function scoutClient(minLiquidity = 5000, maxAgeHours = 72) {
  if (!Number.isFinite(minLiquidity) || minLiquidity < 0 || !Number.isFinite(maxAgeHours) || maxAgeHours <= 0)
    throw new Error('minLiquidity must be a number \u2265 0 and maxAgeHours a number > 0.');
  // new_pools page 1 is only the newest ~20 pools (about a minute of launches);
  // scan the volume-sorted pool list so pools hours old can surface.
  const seen = new Set(), all = [];
  for (let page = 1; page <= 5; page++) {
    if (page > 1) await new Promise((r) => setTimeout(r, 700)); // public-API rate limit
    let j;
    try { j = await getJSON(`${GT}/networks/solana/pools?page=${page}&sort=h24_volume_usd_desc`); }
    catch (e) { if (page === 1) throw e; break; }
    for (const p of j.data || []) {
      if (seen.has(p.attributes.address)) continue;
      seen.add(p.attributes.address); all.push(p);
    }
  }
  const now = Date.now();
  const rows = all.map(p => {
    const a = p.attributes;
    return { name: a.name, pool: a.address,
      baseMint: p.relationships?.base_token?.data?.id?.replace(/^solana_/, '') || null,
      ageHours: (now - Date.parse(a.pool_created_at)) / 3600000,
      reserveUsd: num(a.reserve_in_usd), volume24hUsd: num(a.volume_usd?.h24),
      priceChange1h: num(a.price_change_percentage?.h1) };
  }).filter(r => r.reserveUsd != null && r.reserveUsd >= minLiquidity && r.ageHours >= 0 && r.ageHours <= maxAgeHours)
    .sort((a, b) => b.reserveUsd - a.reserveUsd);
  return { fetchedAt: new Date().toISOString(), scanned: all.length, count: rows.length, rows,
    attribution: 'Data by CoinGecko API (GeckoTerminal pools, 24h-volume sorted)' };
}
