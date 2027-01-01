// pnpm story "a topic": runs motion/tools/story-film.ts with the tsx of ai-worker, the same on Windows, macOS and Linux.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const r = spawnSync(process.execPath, ["--import", "tsx", at("../motion/tools/story-film.ts"), ...process.argv.slice(2)], {
  cwd: at("../ai-worker/"),
  stdio: "inherit",
  env: { ...process.env, INIT_CWD: process.env.INIT_CWD ?? process.cwd() },
});
process.exit(r.status ?? 1);
