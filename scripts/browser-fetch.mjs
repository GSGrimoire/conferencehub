import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const run = promisify(execFile);
const helper = fileURLToPath(new URL("./browser-fetch.py", import.meta.url));

export function browserEnabled(env = process.env) {
  return env.CH_BROWSER === "1" && !env.GITHUB_ACTIONS;
}

export async function fetchBrowser(url, { execute = run, env = process.env } = {}) {
  if (!browserEnabled(env)) throw new Error("Browserhentning er ikke aktiveret i redaktørmiljøet");
  const { stdout } = await execute("python3", [helper, url], {
    timeout: 35000, maxBuffer: 8 * 1024 * 1024, encoding: "utf8",
    env: { PATH: env.PATH || "/usr/bin:/bin", HOME: env.HOME || "/tmp", PYTHONIOENCODING: "utf-8" },
  });
  const result = JSON.parse(stdout);
  if (result.url !== url || typeof result.html !== "string" || !result.html) {
    throw new Error("Ugyldigt svar fra browserhentning");
  }
  return result;
}
