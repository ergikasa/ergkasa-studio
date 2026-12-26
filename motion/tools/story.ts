/**
 * A story in, a proposal out, with the model that the studio uses (ai-worker/src/llm.ts; the key comes from .env, never
 * from the command line):   pnpm exec tsx motion/tools/story.ts wish.txt body.json proposal.txt
 * Nothing is filmed: a person reads the proposal, changes it and says yes.
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs"; import { AnthropicLlm } from "../../ai-worker/src/llm.js"; import { interpret, type Move } from "../src/index.ts";
const [wish, body, out] = process.argv.slice(2); if (!wish || !body || !out) { console.error("usage: tsx motion/tools/story.ts wish.txt body.json proposal.txt"); process.exit(1); }
const J = (f: string | URL): unknown => JSON.parse(readFileSync(f, "utf8")); const dir = new URL("../library/moves/", import.meta.url); const moves = Object.fromEntries(readdirSync(dir).map((f) => J(new URL(f, dir)) as Move).map((m) => [m.name, m])); const b = J(body) as { body?: never };
const p = await interpret(new AnthropicLlm(), { story: readFileSync(wish, "utf8") }, { body: (b.body ?? b) as never, gaits: J(new URL("../library/gaits.json", import.meta.url)) as never, moves });
writeFileSync(out, p.text); console.info(`${p.text}\n${p.sec.toFixed(0)} s, ${p.attempts} attempt(s)\n${p.understood}`); for (const c of p.cannot) console.info(`cannot show: ${c.wanted} -> ${c.instead}`); for (const c of p.claims.filter((q) => !q.sure)) console.info(`please check: ${c.text}`); for (const i of p.issues) console.info(`still open: ${i}`);
