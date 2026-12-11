# Graduation Harvest Surge Rider R3

[![make.fun](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c.svg)](https://make.fun/c/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)
[![rank](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c/ifulchina-ops/pump-azazex-surge-rider-r3/rank.svg)](https://make.fun/c/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)
[![reward](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c/ifulchina-ops/pump-azazex-surge-rider-r3/reward.svg)](https://make.fun/c/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)

A deterministic paper-trading bot for the make.fun Pump.fun Paper Sprint
(`pumpfun-replay/v2`). It reads each coin's recent trade tape — net buy flow,
distinct buyers, sell pressure, price drift, and how concentrated the buying
is — and only opens a position when the flow is broad and still arriving.
Entries start small and pyramid into strength: adds step in on price
confirmation or a shallow dip, grow geometrically, and are capped by a stake
budget that scales with live equity.

Round 3 changes, in short:

- **Graduation bank.** Once a held coin's real reserves reach 75 SOL, the bot
  banks 40% of the position. Near-migration coins are where a paper gain is
  most likely to evaporate on the final judged window, so a slice comes off
  the table before the curve completes.
- **Earned pyramid.** A position whose live exit value reaches 1.4x its basis
  earns a higher stake cap (70% of equity). Capital follows demonstrated
  strength instead of being spread evenly over unproven entries.
- **Stronger weak tier.** Entries that do not clear the strong bar (40+
  buyers with real two-sided flow) still trade, but on a tighter leash: a
  larger weak stake allowance paired with a closer stop, a faster trail, an
  earlier 60% bank at +50%, and a shorter maximum hold.

The strong tier keeps its wider ride: a 15% stop, a bank of half the position
at +100%, a 40% trailing exit armed at +25%, and a looser "ride" mode once
reserves pass 50 SOL. Developer sells and whale sells cut positions early, a
fading tape exits, and rotation swaps the weakest held position out when a
clearly better candidate appears. A light probe pace keeps fill and coin
coverage on schedule without spending real size.

## Honest numbers

Local dev-window backtests are entry quality only. The final score is judged
on hidden data after the window closes, in a regime the dev gate cannot see,
so dev returns are not a forecast of the final result.

## Layout

- `strategy.ts` — the strategy and its parameters (`createStrategy`, `DEFAULT_PARAMS`).
- `main.ts` — entrypoint wiring the strategy into the vendored bot runner.
- `vendor/agentfun-bot.ts` — the make.fun replay SDK, vendored byte-for-byte.
- `.makefun/owner.json` — payout wallet for the entry.
