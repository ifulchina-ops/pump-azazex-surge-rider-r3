// Entrypoint for the Graduation Harvest Surge Rider R3 entry.
// Wires the R3 strategy (with its default parameters) into the vendored
// agent-fun/replay/v2 runner, which speaks the harness protocol on stdio.
import { runBot } from './vendor/agentfun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

await runBot(createStrategy(DEFAULT_PARAMS));
