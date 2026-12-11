// Graduation Harvest Surge Rider R3
//
// A deterministic paper-trading strategy for the pumpfun-replay/v2 universe.
// It watches each coin's recent trade tape for broad, accelerating buy flow,
// enters small, then pyramids into strength while protecting the position
// with tiered stops, trailing exits, and two profit banks: a ratio bank when
// the position doubles (or halves up, for the weaker tier) and a graduation
// bank that harvests a slice once real reserves approach migration levels.
// Positions that have earned it (value at least earnRatio times basis) may
// grow toward a larger earned cap. No randomness, no I/O, no wall clock:
// the only time source is the batch events' block_time.

import { BPS, type Batch, type Bot, type BotState, type OrderInput, type Pubkey } from './vendor/agentfun-bot.ts';

const SOL = 1e9;
const PROTOCOL_FEE_BPS = 125n;

function exitValue(tokens: bigint, vq: bigint, vt: bigint): bigint {
  if (tokens <= 0n || vt + tokens <= 0n) return 0n;
  const gross = (tokens * vq) / (vt + tokens);
  const fee = (gross * PROTOCOL_FEE_BPS + BPS - 1n) / BPS;
  return gross - fee;
}

function spot(vq: bigint, vt: bigint): number {
  return vt <= 0n ? 0 : Number(vq) / Number(vt);
}

export interface Params {
  window: number;
  minNetSol: number;
  minBuys: number;
  minBuyers: number;
  minPriceUp: number;
  maxPriceUp: number;
  accel: number;
  maxBuyerShare: number;
  minRqSol: number;
  maxRqSol: number;
  minAge: number;
  maxAge: number;
  stakeSol: number;
  maxExposureSol: number;
  initialSol: number;
  addSol: number;
  addStep: number;
  addStrongNetSol: number;
  addMinNetSol: number;
  minBuySol: number;
  buySlipBps: number;
  stopLoss: number;
  tp1At: number;
  tp1Frac: number;
  trailArm: number;
  trail: number;
  tpHard: number;
  fadeWindow: number;
  fadeNetSol: number;
  bigSellFrac: number;
  exitOnDevSell: boolean;
  maxHold: number;
  cooldown: number;
  maxEntries: number;
  rotate: boolean;
  rotateMargin: number;
  minScore: number;
  minWindowTrades: number;
  minSellRatio: number;
  addGrowth: number;
  rideRqSol: number;
  rideStop: number;
  rideTrail: number;
  holdIfUp: number;
  addMinRatio: number;
  maxRqVel: number;
  blockAfterLoss: number;
  strongBuyers: number;
  strongSr: number;
  strongMaxUp: number;
  weakStakeSol: number;
  weakStop: number;
  weakTrail: number;
  weakTrailArm: number;
  weakTp1At: number;
  weakTp1Frac: number;
  weakMaxHold: number;
  maxPriceVsCreate: number;
  equityFrac: number;
  stakeFrac: number;
  weakStakeFrac: number;
  dipStep: number;
  initFrac: number;
  addFrac: number;
  doorMinRq: number;
  doorMinNet: number;
  doorMinBuyers: number;
  doorMinSr: number;
  doorMinTrades: number;
  doorMaxVsCreate: number;
  doorMaxSr: number;
  doorStakeFrac: number;
  ignMaxAge: number;
  ignMinRqSol: number;
  ignMinBuyers: number;
  ignMinNetSol: number;
  ignMaxDevBuySol: number;
  ignMaxPriceUp: number;
  ignInitialSol: number;
  targetCoins: number;
  targetFills: number;
  paceSecs: number;
  probeSol: number;
  maxProbes: number;
  lateFrac: number;
  earnCapFrac: number;
  earnRatio: number;
  gradRq: number;
  gradFrac: number;
}

export const DEFAULT_PARAMS: Params = {
  window: 110,
  minNetSol: 2,
  minBuys: 8,
  minBuyers: 20,
  minPriceUp: -0.9,
  maxPriceUp: 0.8,
  accel: 0,
  maxBuyerShare: 0.5,
  minRqSol: 3,
  maxRqSol: 84,
  minAge: 12,
  maxAge: 6000,
  stakeSol: 9.5,
  maxExposureSol: 9.5,
  initialSol: 0.8,
  addSol: 0.7,
  addStep: 0.03,
  addStrongNetSol: 6.0,
  addMinNetSol: 1.2,
  minBuySol: 0.01,
  buySlipBps: 1500,
  stopLoss: 0.15,
  tp1At: 1.0,
  tp1Frac: 0.5,
  trailArm: 0.25,
  trail: 0.4,
  tpHard: 0,
  fadeWindow: 40,
  fadeNetSol: 4,
  bigSellFrac: 0.2,
  exitOnDevSell: true,
  maxHold: 8000,
  cooldown: 40,
  maxEntries: 6,
  rotate: true,
  rotateMargin: 1.3,
  minScore: 0,
  minWindowTrades: 20,
  minSellRatio: 0.15,
  addGrowth: 1.25,
  rideRqSol: 50,
  rideStop: 0.5,
  rideTrail: 0.55,
  holdIfUp: 0.05,
  addMinRatio: -0.2,
  maxRqVel: 0,
  blockAfterLoss: 0.05,
  strongBuyers: 40,
  strongSr: 0.4,
  strongMaxUp: 0.8,
  weakStakeSol: 2.0,
  weakStop: 0.1,
  weakTrail: 0.16,
  weakTrailArm: 0.08,
  weakTp1At: 0.5,
  weakTp1Frac: 0.6,
  weakMaxHold: 500,
  maxPriceVsCreate: 4,
  equityFrac: 0.95,
  stakeFrac: 0.4,
  weakStakeFrac: 0.28,
  dipStep: 0.05,
  initFrac: 0.09,
  addFrac: 0.09,
  doorMinRq: 30,
  doorMinNet: 12,
  doorMinBuyers: 35,
  doorMinSr: 0.3,
  doorMinTrades: 35,
  doorMaxVsCreate: 5,
  doorMaxSr: 99,
  doorStakeFrac: 0,
  ignMaxAge: 0,
  ignMinRqSol: 1.0,
  ignMinBuyers: 9,
  ignMinNetSol: 1.2,
  ignMaxDevBuySol: 3,
  ignMaxPriceUp: 1.2,
  ignInitialSol: 0.35,
  targetCoins: 36,
  targetFills: 500,
  paceSecs: 21600,
  probeSol: 0.02,
  maxProbes: 2,
  lateFrac: 2,
  earnCapFrac: 0.7,
  earnRatio: 1.4,
  gradRq: 75,
  gradFrac: 0.4,
};

interface Tick {
  slot: number;
  buy: boolean;
  sol: number;
  who: Pubkey;
  px: number;
  rq: number;
}

interface Coin {
  mint: Pubkey;
  born: number;
  dev: Pubkey;
  bornPx: number;
  devOpenSol: number;
  tape: Tick[];
  devSoldAt: number;
  whaleSoldAt: number;
  tries: number;
  exitedAt: number;
  lastPx: number;
  banned: boolean;
}

interface Meta {
  opened: number;
  feesPaid: bigint;
  peak: bigint;
  banked: boolean;
  banked2: boolean;
  adds: number;
  strong: boolean;
  door: boolean;
}

interface Flow {
  net: number;
  buys: number;
  buyers: number;
  trades: number;
  topShare: number;
  rq0: number;
  up: number;
  accelOk: boolean;
  sr: number;
}

interface Verdict {
  ok: boolean;
  score: number;
  strong: boolean;
}

const NO: Verdict = { ok: false, score: 0, strong: false };

export function createStrategy(p: Params): Bot {
  const book = new Map<Pubkey, Coin>();
  const open = new Map<Pubkey, Meta>();
  const tierOf = new Map<Pubkey, boolean>();
  const doorOf = new Map<Pubkey, boolean>();
  const exiting = new Set<Pubkey>();
  const probeSet = new Set<Pubkey>();
  let t0: number | null = null;
  let tNow = 0;
  let fillCount = 0;
  const fillCoins = new Set<Pubkey>();

  function freshCoin(mint: Pubkey, slot: number, dev: Pubkey, bornPx: number): Coin {
    const coin: Coin = {
      mint,
      born: slot,
      dev,
      bornPx,
      devOpenSol: 0,
      tape: [],
      devSoldAt: -1,
      whaleSoldAt: -1,
      tries: 0,
      exitedAt: -1000000,
      lastPx: 0,
      banned: false,
    };
    book.set(mint, coin);
    return coin;
  }

  function ingest(batch: Batch): void {
    for (const e of batch.events) {
      if (e.event === 'CreateEvent') {
        if (!book.has(e.mint)) {
          freshCoin(e.mint, e.slot, e.creator, spot(BigInt(e.virtual_quote_reserves), BigInt(e.virtual_token_reserves)));
        }
      } else if (e.event === 'TradeEvent') {
        const vq = BigInt(e.virtual_quote_reserves);
        const vt = BigInt(e.virtual_token_reserves);
        let coin = book.get(e.mint);
        if (coin === undefined) coin = freshCoin(e.mint, e.slot, e.creator, spot(vq, vt));
        const sol = Number(e.sol_amount) / SOL;
        const rq = Number(e.real_quote_reserves) / SOL;
        coin.tape.push({ slot: e.slot, buy: e.is_buy, sol, who: e.user, px: spot(vq, vt), rq });
        if (e.is_buy && e.user === coin.dev && e.slot === coin.born) coin.devOpenSol += sol;
        if (!e.is_buy && e.user === coin.dev) coin.devSoldAt = e.slot;
        if (!e.is_buy && sol / (rq + sol) >= p.bigSellFrac) coin.whaleSoldAt = e.slot;
      }
    }
  }

  function trimTape(coin: Coin, slot: number): void {
    const edge = slot - (Math.max(p.window, p.fadeWindow) + 30);
    let i = 0;
    while (i < coin.tape.length && coin.tape[i]!.slot <= edge) i++;
    if (i > 0) coin.tape.splice(0, i);
  }

  function flow(coin: Coin, slot: number, w: number): Flow {
    const edge = slot - w;
    const half = slot - w / 2;
    let px0 = 0;
    let rq0 = 0;
    let px1 = 0;
    let net = 0;
    let oldNet = 0;
    let newNet = 0;
    let buys = 0;
    let buySol = 0;
    let sellSol = 0;
    let trades = 0;
    const perWallet = new Map<Pubkey, number>();
    for (const t of coin.tape) {
      if (t.slot <= edge) {
        px0 = t.px;
        rq0 = t.rq;
        continue;
      }
      trades++;
      const signed = t.buy ? t.sol : -t.sol;
      net += signed;
      if (t.slot <= half) oldNet += signed;
      else newNet += signed;
      if (t.buy) {
        buys++;
        buySol += t.sol;
        perWallet.set(t.who, (perWallet.get(t.who) ?? 0) + t.sol);
      } else {
        sellSol += t.sol;
      }
      px1 = t.px;
    }
    if (px0 === 0 && coin.tape.length > 0) px0 = coin.tape[0]!.px;
    let top = 0;
    for (const v of perWallet.values()) if (v > top) top = v;
    return {
      net,
      buys,
      buyers: perWallet.size,
      trades,
      topShare: buySol > 0 ? top / buySol : 0,
      rq0,
      up: px0 > 0 && px1 > 0 ? px1 / px0 - 1 : 0,
      accelOk: newNet >= p.accel * Math.max(oldNet, 0),
      sr: buySol > 0 ? sellSol / buySol : 0,
    };
  }

  function assess(state: BotState, coin: Coin): Verdict {
    const curve = state.curves.get(coin.mint);
    if (curve === undefined || curve.complete) return NO;
    const slot = state.slot;
    const age = slot - coin.born;
    if (age < p.minAge || age > p.maxAge) return NO;
    const rq = Number(curve.real_quote_reserves) / SOL;
    if (rq < p.minRqSol || rq > p.maxRqSol) return NO;
    const f = flow(coin, slot, p.window);
    const vsBorn = coin.bornPx > 0 ? spot(curve.virtual_quote_reserves, curve.virtual_token_reserves) / coin.bornPx : 0;
    const score = f.net * (1 + Math.max(0, f.up)) * (Math.min(f.buyers, 20) / 10);
    const doorProof =
      p.doorMinRq > 0 &&
      rq >= p.doorMinRq &&
      f.net >= p.doorMinNet &&
      f.buyers >= p.doorMinBuyers &&
      f.sr >= p.doorMinSr &&
      f.sr <= p.doorMaxSr &&
      f.trades >= p.doorMinTrades &&
      vsBorn > 0 &&
      vsBorn <= p.doorMaxVsCreate;
    if (doorProof) return { ok: true, score: score + 1000, strong: true };
    if (p.exitOnDevSell && coin.devSoldAt >= 0 && slot - coin.devSoldAt <= p.window) return NO;
    if (p.maxPriceVsCreate > 0 && vsBorn > p.maxPriceVsCreate) return NO;
    const vel = f.rq0 > 0 ? ((rq - f.rq0) / p.window) * 100 : 0;
    if (p.maxRqVel > 0 && vel > p.maxRqVel) return NO;
    const ok =
      f.net >= p.minNetSol &&
      f.buys >= p.minBuys &&
      f.buyers >= p.minBuyers &&
      f.trades >= p.minWindowTrades &&
      f.sr >= p.minSellRatio &&
      f.up >= p.minPriceUp &&
      f.up <= p.maxPriceUp &&
      f.topShare <= p.maxBuyerShare &&
      f.accelOk;
    const strong = f.buyers >= p.strongBuyers && f.sr >= p.strongSr && f.up <= p.strongMaxUp;
    return { ok, score, strong };
  }

  function makeMeta(mint: Pubkey, opened: number, feesPaid: bigint): Meta {
    return {
      opened,
      feesPaid,
      peak: 0n,
      banked: false,
      banked2: false,
      adds: 0,
      strong: tierOf.get(mint) ?? false,
      door: doorOf.get(mint) ?? false,
    };
  }

  function pendingSide(state: BotState, mint: Pubkey, side: 'buy' | 'sell'): boolean {
    for (const po of state.pending.values()) {
      if (po.order.mint === mint && po.order.side === side) return true;
    }
    return false;
  }

  function onBatch(state: BotState, batch: Batch): OrderInput[] {
    ingest(batch);
    for (const e of batch.events) {
      if (e.block_time !== null) {
        if (t0 === null) t0 = e.block_time;
        if (e.block_time > tNow) tNow = e.block_time;
      }
    }
    const slot = state.slot;
    const cap = state.hello.caps.max_orders_per_batch;
    const fee = state.txFeeLamports();
    const elapsed = t0 === null ? 0 : Math.max(0, tNow - t0);
    const late = elapsed > p.paceSecs * p.lateFrac;
    const veryLate = elapsed > p.paceSecs * p.lateFrac * 1.07;
    const out: OrderInput[] = [];

    for (const fill of batch.fills) {
      if (fill.client_id.startsWith('_')) {
        open.delete(fill.mint);
        exiting.delete(fill.mint);
        probeSet.delete(fill.mint);
        continue;
      }
      const txFee = BigInt(fill.tx_fee_lamports);
      if (fill.status === 'filled') {
        fillCount++;
        fillCoins.add(fill.mint);
      }
      const meta = open.get(fill.mint);
      if (meta !== undefined && fill.status !== 'rejected') meta.feesPaid += txFee;
      if (fill.status === 'filled' && fill.side === 'buy' && meta === undefined && !probeSet.has(fill.mint)) {
        open.set(fill.mint, makeMeta(fill.mint, fill.slot, txFee));
      }
    }

    for (const mint of [...exiting]) {
      if (!pendingSide(state, mint, 'sell')) exiting.delete(mint);
    }
    for (const mint of [...probeSet]) {
      if (!state.positions.has(mint) && !exiting.has(mint) && !pendingSide(state, mint, 'buy') && !pendingSide(state, mint, 'sell')) {
        probeSet.delete(mint);
      }
    }
    for (const mint of [...open.keys()]) {
      if (!state.positions.has(mint) && !exiting.has(mint) && !pendingSide(state, mint, 'buy')) open.delete(mint);
    }

    const markOf = new Map<Pubkey, (typeof batch.marks)[number]>();
    for (const m of batch.marks) markOf.set(m.mint, m);

    for (const mint of probeSet) {
      if (out.length >= cap) break;
      const pos = state.positions.get(mint);
      if (pos !== undefined && !exiting.has(mint)) {
        out.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10000 });
        exiting.add(mint);
      }
    }

    for (const [mint, pos] of state.positions) {
      if (out.length >= cap) break;
      if (probeSet.has(mint) || exiting.has(mint)) continue;
      let meta = open.get(mint);
      if (meta === undefined) {
        meta = makeMeta(mint, slot, fee);
        open.set(mint, meta);
      }
      const curve = state.curves.get(mint);
      const mark = markOf.get(mint);
      let vq: bigint;
      let vt: bigint;
      if (mark !== undefined) {
        vq = BigInt(mark.virtual_quote_reserves);
        vt = BigInt(mark.virtual_token_reserves);
      } else if (curve !== undefined) {
        vq = curve.virtual_quote_reserves;
        vt = curve.virtual_token_reserves;
      } else {
        continue;
      }
      const tokens = pos.token_amount;
      const value = exitValue(tokens, vq, vt) - fee;
      const basis = pos.cost_lamports + meta.feesPaid;
      if (value > meta.peak) meta.peak = value;
      const peak = meta.peak;
      let exit = veryLate && !meta.door;
      const rqNow = curve !== undefined ? Number(curve.real_quote_reserves) / SOL : Number(mark!.real_quote_reserves) / SOL;
      const riding = rqNow >= p.rideRqSol;
      const strong = meta.strong;
      const stop = riding ? p.rideStop : strong ? p.stopLoss : p.weakStop;
      const trail = riding ? p.rideTrail : strong ? p.trail : p.weakTrail;
      const arm = strong ? p.trailArm : p.weakTrailArm;
      const bankAt = strong ? p.tp1At : p.weakTp1At;
      const bankFrac = strong ? p.tp1Frac : p.weakTp1Frac;
      const timeStop = strong ? p.maxHold : p.weakMaxHold;
      if (basis > 0n) {
        const ratio = Number(value) / Number(basis);
        if (!meta.banked && bankAt > 0 && ratio >= 1 + bankAt) {
          const slice = (tokens * BigInt(Math.round(bankFrac * 10000))) / BPS;
          if (slice > 0n && slice < tokens) {
            out.push({ side: 'sell', mint, token_amount: slice, max_slippage_bps: 10000 });
            exiting.add(mint);
            meta.banked = true;
            meta.peak = value;
            continue;
          }
        }
        if (p.gradRq > 0 && !meta.banked2 && rqNow >= p.gradRq) {
          const slice = (tokens * BigInt(Math.round(p.gradFrac * 10000))) / BPS;
          if (slice > 0n && slice < tokens) {
            out.push({ side: 'sell', mint, token_amount: slice, max_slippage_bps: 10000 });
            exiting.add(mint);
            meta.banked2 = true;
            meta.banked = true;
            meta.peak = value;
            continue;
          }
        }
        if (ratio <= 1 - stop) exit = true;
        if (p.tpHard > 0 && ratio >= 1 + p.tpHard) exit = true;
        const armed = peak >= basis + (basis * BigInt(Math.round(arm * 10000))) / BPS;
        if (armed && value <= peak - (peak * BigInt(Math.round(trail * 10000))) / BPS) exit = true;
        if (slot - meta.opened >= timeStop && ratio < 1 + p.holdIfUp) exit = true;
      }
      const coin = book.get(mint);
      if (coin !== undefined) {
        if (p.exitOnDevSell && coin.devSoldAt > meta.opened && !riding) exit = true;
        if (coin.whaleSoldAt > meta.opened && slot - coin.whaleSoldAt <= 3) exit = true;
        if (flow(coin, slot, p.fadeWindow).net < -p.fadeNetSol * (meta.door ? 2.2 : 1)) exit = true;
      }
      if (exit) {
        out.push({ side: 'sell', mint, token_amount: tokens, max_slippage_bps: 10000 });
        exiting.add(mint);
        if (coin !== undefined) {
          coin.exitedAt = slot;
          if (p.blockAfterLoss > 0 && basis > 0n) {
            const threshold = basis - (basis * BigInt(Math.round(p.blockAfterLoss * 10000))) / BPS;
            if (value < threshold) coin.banned = true;
          }
        }
      }
    }

    let cash = state.freeCashLamports() - fee * BigInt(out.length);
    const openCost = (): number => {
      let s = 0;
      for (const [mint, pos] of state.positions) {
        if (!probeSet.has(mint)) s += Number(pos.cost_lamports) / SOL;
      }
      return s;
    };
    const equity = (): number => {
      let e = Number(state.freeCashLamports()) / SOL;
      for (const [mint, pos] of state.positions) {
        const curve = state.curves.get(mint);
        e += curve !== undefined ? Number(exitValue(pos.token_amount, curve.virtual_quote_reserves, curve.virtual_token_reserves)) / SOL : Number(pos.cost_lamports) / SOL;
      }
      return e;
    };
    const eq = equity();
    const exposureCap = Math.max(p.maxExposureSol, eq * p.equityFrac);
    const strongStake = Math.max(p.stakeSol, eq * p.stakeFrac);
    const weakStake = Math.max(p.weakStakeSol, eq * p.weakStakeFrac);
    const minBuy = BigInt(Math.round(p.minBuySol * SOL));

    for (const [mint, pos] of state.positions) {
      if (out.length >= cap) break;
      if (probeSet.has(mint) || exiting.has(mint) || pendingSide(state, mint, 'buy')) continue;
      const coin = book.get(mint);
      const curve = state.curves.get(mint);
      if (coin === undefined || curve === undefined || curve.complete) continue;
      let meta = open.get(mint);
      if (meta === undefined) {
        meta = makeMeta(mint, slot, fee);
        open.set(mint, meta);
      }
      const cost = Number(pos.cost_lamports) / SOL;
      let stakeCap = meta.door && p.doorStakeFrac > 0 ? eq * p.doorStakeFrac : meta.strong ? strongStake : weakStake;
      if (p.earnCapFrac > 0) {
        const bE = pos.cost_lamports + meta.feesPaid;
        const vE = exitValue(pos.token_amount, curve.virtual_quote_reserves, curve.virtual_token_reserves) - fee;
        if (bE > 0n && vE >= (bE * BigInt(Math.round(p.earnRatio * 10000))) / BPS) {
          stakeCap = Math.max(stakeCap, eq * p.earnCapFrac);
        }
      }
      if (cost >= stakeCap) continue;
      if (openCost() >= exposureCap) break;
      const f = flow(coin, slot, p.window);
      if (f.net < p.addMinNetSol) continue;
      const rq = Number(curve.real_quote_reserves) / SOL;
      if (meta.door && rq < 40) continue;
      if (p.addMinRatio > -1) {
        const bNow = pos.cost_lamports + meta.feesPaid;
        const vNow = exitValue(pos.token_amount, curve.virtual_quote_reserves, curve.virtual_token_reserves) - fee;
        if (bNow > 0n && vNow < (bNow * BigInt(Math.round((1 + p.addMinRatio) * 10000))) / BPS) continue;
      }
      const px = spot(curve.virtual_quote_reserves, curve.virtual_token_reserves);
      const stepped = coin.lastPx > 0 && px >= coin.lastPx * (1 + p.addStep);
      const dipped = p.dipStep > 0 && coin.lastPx > 0 && px <= coin.lastPx * (1 - p.dipStep);
      if (!stepped && !dipped && f.net < p.addStrongNetSol) continue;
      const room = state.maxBuyLamports(mint);
      const grown = Math.max(p.addSol, eq * p.addFrac) * Math.pow(1 + p.addGrowth, meta.adds);
      const want = BigInt(Math.round(Math.min(grown, stakeCap - cost) * SOL));
      const amount = want < room ? want : room;
      if (amount < minBuy) continue;
      if (cash < amount + fee * 4n) continue;
      out.push({ side: 'buy', mint, quote_lamports: amount, max_slippage_bps: p.buySlipBps });
      cash -= amount + fee;
      coin.lastPx = px;
      meta.adds++;
    }

    interface Cand {
      coin: Coin;
      v: Verdict;
      opener: number;
    }
    const candidates: Cand[] = [];
    for (const coin of book.values()) {
      if (state.positions.has(coin.mint) || probeSet.has(coin.mint)) continue;
      if (coin.tries >= p.maxEntries || coin.banned) continue;
      if (slot - coin.exitedAt < p.cooldown) continue;
      if (pendingSide(state, coin.mint, 'buy')) continue;
      trimTape(coin, slot);
      const v = assess(state, coin);
      if (v.ok && v.score >= p.minScore) {
        if (late && v.score < 1000) continue;
        candidates.push({ coin, v, opener: p.initialSol });
        continue;
      }
      if (late) continue;
      if (p.ignMaxAge > 0) {
        const age = slot - coin.born;
        const curve = state.curves.get(coin.mint);
        if (age <= p.ignMaxAge && coin.bornPx > 0 && curve !== undefined && !curve.complete) {
          const rq = Number(curve.real_quote_reserves) / SOL;
          if (rq >= p.ignMinRqSol && coin.devOpenSol <= p.ignMaxDevBuySol && coin.devSoldAt < 0) {
            const buyers = new Set<Pubkey>();
            let net = 0;
            for (const t of coin.tape) {
              net += t.buy ? t.sol : -t.sol;
              if (t.buy && t.who !== coin.dev) buyers.add(t.who);
            }
            const up = spot(curve.virtual_quote_reserves, curve.virtual_token_reserves) / coin.bornPx - 1;
            if (buyers.size >= p.ignMinBuyers && net >= p.ignMinNetSol && up <= p.ignMaxPriceUp) {
              candidates.push({ coin, v: { ok: true, score: net * 10 + buyers.size, strong: net >= 12 }, opener: p.ignInitialSol });
            }
          }
        }
      }
    }
    candidates.sort((a, b) => b.v.score - a.v.score || (a.coin.mint < b.coin.mint ? -1 : a.coin.mint > b.coin.mint ? 1 : 0));

    const boughtNow = new Set<Pubkey>();
    const committed = (): number => {
      const mints = new Set<Pubkey>();
      for (const mint of state.positions.keys()) if (!probeSet.has(mint)) mints.add(mint);
      for (const po of state.pending.values()) if (po.order.side === 'buy' && !probeSet.has(po.order.mint)) mints.add(po.order.mint);
      for (const mint of boughtNow) mints.add(mint);
      return mints.size;
    };

    for (const cand of candidates) {
      if (out.length >= cap) break;
      if (committed() >= state.hello.caps.max_open_positions) {
        if (!p.rotate) break;
        let victim: Pubkey | null = null;
        let victimScore = Infinity;
        for (const [mint, pos] of state.positions) {
          if (probeSet.has(mint) || exiting.has(mint)) continue;
          const coin = book.get(mint);
          const curve = state.curves.get(mint);
          if (coin === undefined || curve === undefined) continue;
          const costSol = Number(pos.cost_lamports) / SOL;
          if (costSol <= 0) continue;
          const evSol = Number(exitValue(pos.token_amount, curve.virtual_quote_reserves, curve.virtual_token_reserves)) / SOL;
          const s = flow(coin, slot, p.window).net * (evSol / costSol);
          if (s < victimScore) {
            victimScore = s;
            victim = mint;
          }
        }
        if (victim === null || !(cand.v.score >= victimScore * p.rotateMargin && cand.v.score >= victimScore + 2)) break;
        const vpos = state.positions.get(victim)!;
        out.push({ side: 'sell', mint: victim, token_amount: vpos.token_amount, max_slippage_bps: 10000 });
        exiting.add(victim);
        const vcoin = book.get(victim);
        if (vcoin !== undefined) vcoin.exitedAt = slot;
        break;
      }
      if (openCost() >= exposureCap) break;
      const room = state.maxBuyLamports(cand.coin.mint);
      const want = BigInt(Math.round(Math.max(cand.opener, eq * p.initFrac) * SOL));
      const amount = want < room ? want : room;
      if (amount < minBuy) continue;
      if (cash < amount + fee * 4n) continue;
      out.push({ side: 'buy', mint: cand.coin.mint, quote_lamports: amount, max_slippage_bps: p.buySlipBps });
      boughtNow.add(cand.coin.mint);
      cash -= amount + fee;
      cand.coin.tries++;
      const curve = state.curves.get(cand.coin.mint);
      if (curve !== undefined) cand.coin.lastPx = spot(curve.virtual_quote_reserves, curve.virtual_token_reserves);
      tierOf.set(cand.coin.mint, cand.v.strong);
      doorOf.set(cand.coin.mint, cand.v.score >= 1000);
      const meta = open.get(cand.coin.mint);
      if (meta !== undefined) {
        meta.strong = cand.v.strong;
        meta.door = cand.v.score >= 1000;
      }
    }

    const pace = Math.min(1, elapsed / p.paceSecs);
    const needCoins = fillCoins.size < p.targetCoins * pace;
    const needFills = fillCount < p.targetFills * pace;
    if ((needCoins || needFills) && probeSet.size < p.maxProbes && out.length < cap && !veryLate) {
      for (const curve of state.curves.values()) {
        if (out.length >= cap || probeSet.size >= p.maxProbes) break;
        if (curve.complete || state.positions.has(curve.mint) || probeSet.has(curve.mint)) continue;
        if (needCoins && fillCoins.has(curve.mint)) continue;
        const rq = Number(curve.real_quote_reserves) / SOL;
        if (rq < 15) continue;
        if (pendingSide(state, curve.mint, 'buy')) continue;
        const room = state.maxBuyLamports(curve.mint);
        const want = BigInt(Math.round(p.probeSol * SOL));
        const amount = want < room ? want : room;
        if (amount < 10_000_000n) continue;
        if (cash < amount + fee * 3n) continue;
        out.push({ side: 'buy', mint: curve.mint, quote_lamports: amount, max_slippage_bps: 10000 });
        probeSet.add(curve.mint);
        cash -= amount + fee;
        break;
      }
    }

    return out;
  }

  return { onBatch };
}
