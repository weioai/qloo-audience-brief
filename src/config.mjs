// Environment -> configuration. Unknown values fall back to the safe defaults
// (fixtures data, template narrative). The Qloo key is held in a non-enumerable
// property so JSON.stringify / console.log / object spread can never leak it.

export const VERSION = "0.1.0";
export const DEFAULT_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
export const LLM_MODES = ["recorded", "workers-ai", "template"];

// Calling Workers AI from inside a Worker is off unless the deployer states, with
// WORKERS_AI_APPROVED = "yes", that their own model policy allows that route.
export const WORKERS_AI_APPROVAL_VALUE = "yes";

// null when REPO_URL is unset or not https: the page then says the source is not published
// yet instead of linking to a repository that may not exist.
function safeRepoUrl(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

export function readConfig(env) {
  const e = env && typeof env === "object" ? env : {};
  const mode = e.MODE === "live" ? "live" : "fixtures";
  const requested = LLM_MODES.includes(e.LLM_MODE) ? e.LLM_MODE : "template";
  let llmMode = requested;
  // Recorded narratives describe fixture data; never pair them with live Qloo data.
  if (mode === "live" && llmMode === "recorded") llmMode = "template";
  // Fail closed: workers-ai needs the explicit approval flag.
  const workersAiBlocked = llmMode === "workers-ai" && e.WORKERS_AI_APPROVED !== WORKERS_AI_APPROVAL_VALUE;
  if (workersAiBlocked) llmMode = "template";
  const key = typeof e.QLOO_API_KEY === "string" ? e.QLOO_API_KEY.trim() : "";
  const model = typeof e.LLM_MODEL === "string" && e.LLM_MODEL.trim() ? e.LLM_MODEL.trim() : DEFAULT_MODEL;
  const config = {
    mode,
    llmMode,
    model,
    repoUrl: safeRepoUrl(e.REPO_URL),
    qlooConfigured: key.length > 0,
    workersAiBlocked,
    // True when a request can cost money or quota (live Qloo calls or model calls).
    spends: mode === "live" || llmMode === "workers-ai",
  };
  Object.defineProperty(config, "qlooKey", { value: key, enumerable: false });
  return Object.freeze(config);
}
