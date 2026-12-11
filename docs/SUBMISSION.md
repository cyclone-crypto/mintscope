# Superteam submission pack — Long Tail, AI Agents track

- **Deadline:** 15 Dec 2026, 23:59 UTC (16 Dec 06:59 WIB). Results 22 Dec.
- **Listing:** https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data/
- **Prizes (USDC):** 1st $3,000 · 2nd $2,000 · 3rd $1,250 (+ CoinGecko API plans; 4th/5th plan only)

## Project name
MintScope — Solana Token Due-Diligence Agent

## One-liner
Paste a Solana mint; an autonomous agent investigates it with CoinGecko onchain + safety data, verifies authority and holders on Solana mainnet, and writes a scored memo where every number links to its source.

## How CoinGecko API is used (paste into form)
CoinGecko data is the core of every investigation: onchain token + top pools (price, liquidity reserve, 24h volume, FDV, buy/sell flow), token info (GT Score, holder count and top-10 concentration, mint/freeze flags), listed-coin price cross-check via /simple/price, and GeckoTerminal new_pools for the scout. With an Analyst key it calls the CoinGecko Pro onchain API server-side; without one it falls back to CoinGecko's public GeckoTerminal API so judges can run it instantly. Attribution "Data by CoinGecko API" appears in the UI and every exported memo.

## How Solana is used (paste into form)
Every investigation reads Solana mainnet directly via RPC: getAccountInfo on the mint (decimals, supply, real mint/freeze authorities) and getTokenLargestAccounts for holder concentration, cross-checked against CoinGecko data at a recorded slot. All market data is Solana onchain pool data, and the scout screens newly created Solana pools.

## Still needed before submit (Tuan)
1. Claim free Analyst API key — form closes **12 Dec 2026, 23:59 UTC**: https://tally.so/r/4arjxO (asks for Earn profile + email; key arrives by email). Put key in `.env` only, never commit/share.
2. Approve publishing this folder as a public GitHub repo under cyclone-crypto (suggested name: `mintscope`).
3. Record ≤3-min demo video from docs/DEMO-SCRIPT.md (YouTube/Loom/X public link).
4. Take 2–4 screenshots (docs/SCREENSHOTS.md) into README.
5. Optional but encouraged: build-in-public X post tagging @coingecko_api and @superteam.
6. Submit on the listing before 15 Dec 23:59 UTC with repo link, demo link, and the texts above.
