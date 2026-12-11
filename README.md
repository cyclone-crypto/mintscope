# MintScope — Solana Token Due-Diligence Agent

Paste a Solana mint. MintScope's agent investigates it end to end and writes a scored memo where **every number is traceable to its source**:

1. **CoinGecko onchain market data** — price, liquidity reserve, 24h volume, FDV/market cap, top pools with buy/sell flow.
2. **CoinGecko safety info** — GT Score, holder count, top-10 holder concentration, mint/freeze authority flags.
3. **Solana mainnet ground truth** — the mint account itself (decimals, supply, mint/freeze authority) and largest token accounts, read live via Solana RPC at a recorded slot.
4. **Transparent scoring** — a 0–100 risk score where every point added or removed is listed with its reason. The score is MintScope's own computation, not a CoinGecko field.
5. **Evidence ledger + agent trace** — each fact with its endpoint source and timestamp; each agent step with success/failure.
6. **New-pool scout** — screens fresh Solana pools (reserve ≥ $5k, age ≤ 72h by default) and sends any candidate straight into a full investigation.
7. **Copyable memo** — one click exports the investigation as Markdown for sharing.

Built during the CoinGecko × Superteam **Long Tail** hackathon (1–15 Dec 2026), AI Agents track, as a new standalone project.

## Run it (under 1 minute, no dependencies)

Requires Node.js ≥ 18. No `npm install` needed — zero dependencies.

```bash
cp .env.example .env   # optional: add your CoinGecko Analyst key
node server.js         # or: npm start
# open http://localhost:4173
```

Without a key, MintScope runs on CoinGecko's public GeckoTerminal API plus the CoinGecko public price API, so judges can run it immediately. With `COINGECKO_API_KEY` set, the same investigation uses the CoinGecko Pro onchain API (`pro-api.coingecko.com`, `x-cg-pro-api-key` header) — the UI and trace always state which mode produced the numbers. The key is read server-side from `.env` only and is never sent to the browser or committed (`.env` is gitignored).

Try: USDC `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`, BONK `DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263`, or scout new pools and investigate a fresh mint to see the agent flag thin liquidity and concentrated holders.

## How CoinGecko API is used

CoinGecko data drives every part of the product:

| Agent step | Endpoint |
|---|---|
| Token price, liquidity, volume, FDV, top pools | `GET /onchain/networks/solana/tokens/{mint}?include=top_pools` (Pro) / GeckoTerminal equivalent (public) |
| GT Score, holders, concentration, authority flags | `GET /onchain/networks/solana/tokens/{mint}/info` |
| Listed-coin price cross-check | `GET /simple/price?ids={coingecko_coin_id}&include_24hr_change=true` |
| New-pool scout | `GET /networks/solana/new_pools` (GeckoTerminal) |

Data by CoinGecko API — attribution is shown in the UI footer, the scout results, and every exported memo, per the CoinGecko attribution guide.

## How Solana is used

- Live **Solana mainnet RPC** reads on every investigation: `getAccountInfo` (jsonParsed) on the mint account for decimals, supply, and the real mint/freeze authorities, and `getTokenLargestAccounts` for holder concentration — verified against CoinGecko's info rather than trusting one source.
- All market data is Solana onchain data (network id `solana`): pools, reserves, and DEX buy/sell flow.
- The scout screens newly created Solana pools and investigates their base mints.

## Live demo

**https://cyclone-crypto.github.io/mintscope/** — static demo running the same agent in your browser against CoinGecko's public GeckoTerminal API + Solana RPC (no key embedded; deep links: `?mint=<address>`, `?scout=1`). The local server mode additionally uses the CoinGecko Pro onchain API when `COINGECKO_API_KEY` is set.

Demo video (75s): [docs/mintscope-demo.mp4](docs/mintscope-demo.mp4)

## Screenshots

![USDC investigation — score, reasons, agent trace, evidence ledger](docs/screenshots/1-usdc-investigation.png)
![BONK investigation](docs/screenshots/2-bonk-investigation.png)
![New-pool scout](docs/screenshots/3-new-pool-scout.png)

## Honest limitations

- `getTokenLargestAccounts` is rate-limited on the public Solana RPC; when it fails, the trace says so and holder concentration falls back to CoinGecko's distribution data. Set `SOLANA_RPC_URL` to a dedicated endpoint for reliability.
- The score is a transparent heuristic for triage, not financial advice and not a guarantee of safety.

## License

MIT
