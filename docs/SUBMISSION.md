# Superteam submission pack — Long Tail, AI Agents track

- **Deadline:** 15 Dec 2026, 23:59 UTC (16 Dec 06:59 WIB). Results 22 Dec.
- **Listing:** https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data/
- **Prizes (USDC):** 1st $3,000 · 2nd $2,000 · 3rd $1,250 (+ CoinGecko API plans; 4th/5th plan only)
- **Status 11 Dec:** Earn profile created, Analyst API claim form submitted (key by email), repo public, live demo up, screenshots + demo video in repo.

## Copy-paste fields

### Project name
MintScope — Solana Token Due-Diligence Agent

### One-liner / short description
Paste a Solana mint; an autonomous agent investigates it with CoinGecko onchain + safety data, verifies authority and holders on Solana mainnet, and writes a scored memo where every number links to its source.

### Live demo URL
https://cyclone-crypto.github.io/mintscope/

### GitHub repo
https://github.com/cyclone-crypto/mintscope

### Demo video
docs/mintscope-demo.mp4 in the repo (75s captioned walkthrough). If the form needs a hosted link, upload this file to YouTube/Loom/X and paste that URL.

### Screenshots
docs/screenshots/1-usdc-investigation.png, 2-bonk-investigation.png, 3-new-pool-scout.png (also embedded in README).

### How CoinGecko API is used
CoinGecko data is the core of every investigation: onchain token + top pools (price, liquidity reserve, 24h volume, FDV, buy/sell flow), token info (GT Score, holder count and top-10 concentration, mint/freeze flags), listed-coin price cross-check via /simple/price, and GeckoTerminal new_pools for the scout. With an Analyst key it calls the CoinGecko Pro onchain API server-side; without one it falls back to CoinGecko's public GeckoTerminal API so judges can run it instantly — including the hosted static demo. Attribution "Data by CoinGecko API" appears in the UI and every exported memo.

### How Solana is used
Every investigation reads Solana mainnet directly via RPC: getAccountInfo on the mint (decimals, supply, real mint/freeze authorities) and getTokenLargestAccounts for holder concentration, cross-checked against CoinGecko data at a recorded slot. All market data is Solana onchain pool data, and the scout screens newly created Solana pools.

### Built during the hackathon
New standalone project built 11 Dec 2026 for the Long Tail hackathon (AI Agents track); commit history in the public repo.

## Remaining steps (Tuan)
1. When the Analyst key email arrives: do not share/commit it. Tell Muse it arrived; optionally test Pro mode locally via .env.
2. Optional: upload docs/mintscope-demo.mp4 to YouTube/Loom/X for a hosted demo link; optional build-in-public X post tagging @coingecko_api and @superteam.
3. Submit on the listing before 15 Dec 23:59 UTC using the fields above.
