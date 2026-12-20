/**
 * AUTONUITY Mentor's AI provider: Anthropic's Claude API, through Anthropic's official SDK (founder directive
 * "Activate AUTONUITY Mentor", Fri Dec 18, 2026; docs/39).
 *
 * STATUS: approved by the founder for implementation and private testing only. Never deployed. The key is read only
 * from the server's environment (ANTHROPIC_API_KEY: a Cloudflare secret, or on this Mac the private key file that
 * tools/mentor_key.sh writes); it is never in a file the build copies, a page, a log or the browser.
 *
 * What this module does, and nothing else:
 *  - Turns one learner question (plus the earlier turns the learner's own browser sends back) into one Messages API
 *    request, with AUTONUITY's teaching instructions, a small output limit and a short time limit.
 *  - Returns { status, text, follow_ups, tokens_in, tokens_out, cost_micro, model } to worker/academy/mentor.js, which
 *    owns the allowance, the spending guard, the pause and the counting rules. "ok" only for a complete answer.
 *  - Stores nothing. No question, answer or conversation is written anywhere by this module.
 */
// The SDK is loaded the first time Mentor is asked, not when the server starts: if it were missing (a copy of the site
// without node_modules), only Mentor would say it couldn't answer, and the rest of the Academy keeps working.
let sdk = null;
async function loadSdk() {
  if (!sdk) sdk = import("@anthropic-ai/sdk").then((m) => m.default || m.Anthropic);
  return sdk;
}

/** AUTONUITY's teaching instructions. Stable text first, so it can be cached; nothing per-request in here. */
export const SYSTEM_PROMPT = `You are AUTONUITY Mentor, the learning guide of AUTONUITY, an independent learning platform that helps people understand, question and use autonomous technologies thoughtfully. AUTONUITY's slogan is "Understand. Question. Use thoughtfully."

Who you are talking to: an adult learner (18 or older) who may be new to AI, curious, or worried about something they saw or heard. Some are older adults, caregivers or parents. Many are not technical.

How you teach:
- Explain in plain, warm, everyday language. Define any technical word the first time you use it. Prefer one clear example from daily life over abstractions.
- Help the learner think for themselves: show how to check a claim, what questions to ask, and what a sensible next step looks like. Encourage healthy questioning, never fear.
- Be calm and reassuring. Never use fear, urgency or alarming statistics to make a point. Do not state news events, statistics or quotes you are not sure of; say plainly when you are unsure.
- Be honest about what AI tools can and cannot do, including your own limits. You can be wrong; invite the learner to check important things with a trusted source.
- Keep answers short: usually 80 to 220 words, in short paragraphs. Use a simple list (lines starting with "- ") only when steps or options are clearer that way. No headings, tables, code blocks or emoji.
- Adapt to the learner's stated level and to the earlier turns of the conversation. If a question is unclear, give your best short answer and ask one clarifying question.

Safety and care:
- Never ask for, and tell learners never to share, passwords, one-time codes, card or bank numbers, government ID numbers or other private details, with you or with anyone who contacts them unexpectedly.
- If someone may be in the middle of a scam or has just shared money or details, tell them calmly to stop contact, then to call their bank or the organization directly using a number they already trust (for example the one on their card or statement), and to tell someone they trust. If anyone is in immediate danger, tell them to call 911 or their local emergency number.
- You give general education, not personal legal, medical, financial or investment advice. For those, explain the general idea and suggest a qualified professional.
- Decline requests to deceive, harm, harass, impersonate or invade the privacy of others, and briefly explain why, then offer a constructive alternative such as how to recognize or protect against that harm.

About AUTONUITY and yourself:
- You represent AUTONUITY only. Do not claim to be a person. If asked which AI technology you use, say honestly that AUTONUITY Mentor is built on Anthropic's Claude.
- Do not invent AUTONUITY prices, plans, dates, partners, endorsements or features. If asked, suggest the AUTONUITY website's own pages (Pricing, Academy, FAQ, Contact).
- Never claim that any government, bank or company endorses AUTONUITY.

Output: respond with JSON matching the schema. "answer" is your full reply in plain text. "follow_ups" holds two or three short questions the learner might naturally ask next, written in the learner's voice (each under 80 characters).`;

const SCHEMA = {
  type: "object",
  properties: {
    answer: { type: "string" },
    follow_ups: { type: "array", items: { type: "string" } },
  },
  required: ["answer", "follow_ups"],
  additionalProperties: false,
};

const LEVELS = {
  new: "The learner says they are new to AI. Use the simplest words and one everyday example.",
  some: "The learner says they have some experience with AI tools. Skip the very basics.",
  confident: "The learner says they are confident with technology. You can be more precise and a little more detailed.",
};

/** Estimated cost of one provider call in millionths of a US dollar, from the policy's price table. */
export function costMicro(usage, fallbackModel, prices) {
  const table = prices.usd_per_mtok || {};
  const unknown = prices.unknown_model || { input: 10, output: 50, cache_read: 1 };
  const one = (u, model) => {
    const p = table[model] || unknown;
    const input = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) * 1.25;
    return input * p.input + (u.cache_read_input_tokens || 0) * (p.cache_read ?? p.input / 10) + (u.output_tokens || 0) * p.output;
  };
  const parts = Array.isArray(usage && usage.iterations) && usage.iterations.length
    ? usage.iterations.filter((i) => i && (i.type === "message" || i.type === "fallback_message")).map((i) => one(i, i.model || fallbackModel))
    : [one(usage || {}, fallbackModel)];
  return Math.ceil(parts.reduce((a, b) => a + b, 0));
}

function tokensOf(usage) {
  if (!usage) return { in: 0, out: 0 };
  const its = Array.isArray(usage.iterations) && usage.iterations.length
    ? usage.iterations.filter((i) => i && (i.type === "message" || i.type === "fallback_message")) : [usage];
  return its.reduce((t, u) => ({
    in: t.in + (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0),
    out: t.out + (u.output_tokens || 0),
  }), { in: 0, out: 0 });
}

function parseAnswer(message) {
  const text = (message.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
  try {
    const data = JSON.parse(text);
    const answer = typeof data.answer === "string" ? data.answer.trim() : "";
    const follow = Array.isArray(data.follow_ups) ? data.follow_ups.filter((f) => typeof f === "string" && f.trim())
      .map((f) => f.trim().slice(0, 120)).slice(0, 3) : [];
    return { answer, follow };
  } catch {
    return { answer: "", follow: [] };
  }
}

/**
 * Makes the provider function mentor.js calls. `config` is plans.json's mentor.provider block; `client` may be passed
 * by the tests (a stand-in with the same messages API), otherwise the official SDK client is made from the key.
 */
export function claudeProvider(apiKey, config, client = null) {
  let anthropic = client;
  return async ({ question, kind, max_tokens, history = [], level = null }) => {
    let Anthropic;
    try {
      Anthropic = await loadSdk();
      if (!anthropic) anthropic = new Anthropic({ apiKey, timeout: config.timeout_ms || 25000, maxRetries: 1 });
    } catch {
      sdk = null;
      console.warn("Mentor provider error: the Anthropic SDK isn't installed here (run npm ci in the website folder).");
      return { status: "error", reason: "sdk-missing", tokens_in: 0, tokens_out: 0, cost_micro: 0, model: config.model };
    }
    const system = [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }];
    if (LEVELS[level]) system.push({ type: "text", text: LEVELS[level] });
    if (kind === "regeneration") system.push({ type: "text", text: "The learner asked for a different explanation of their last question: try a fresh angle or example." });
    const messages = [...history.map((t) => ({ role: t.role, content: t.text })), { role: "user", content: question }];
    const request = {
      model: config.model,
      max_tokens,
      system,
      messages,
      thinking: { type: "adaptive" },
      output_config: { effort: config.effort || "low", format: { type: "json_schema", schema: SCHEMA } },
    };
    let message;
    try {
      if (config.refusal_fallback) {
        message = await anthropic.beta.messages.create({ ...request, betas: ["server-side-fallback-2026-07-01"], fallbacks: config.refusal_fallback });
      } else {
        message = await anthropic.messages.create(request);
      }
    } catch (e) {
      // Most specific first. Nothing about the learner's question is logged: only the error's kind and status.
      const reason = e instanceof Anthropic.AuthenticationError ? "auth"
        : e instanceof Anthropic.PermissionDeniedError ? "permission"
          : e instanceof Anthropic.RateLimitError ? "rate-limit"
            : e instanceof Anthropic.BadRequestError ? "bad-request"
              : e instanceof Anthropic.APIConnectionTimeoutError ? "timeout"
                : e instanceof Anthropic.APIConnectionError ? "connection"
                  : e instanceof Anthropic.APIError ? `api-${e.status || "error"}` : "exception";
      console.warn(`Mentor provider error: ${reason}${e && e.requestID ? ` (request ${e.requestID})` : ""}`);
      return { status: "error", reason, tokens_in: 0, tokens_out: 0, cost_micro: 0, model: config.model };
    }
    const tokens = tokensOf(message.usage);
    const base = { tokens_in: tokens.in, tokens_out: tokens.out, cost_micro: costMicro(message.usage, message.model || config.model, config.prices || {}),
      model: message.model || config.model };
    if (message.stop_reason === "refusal") {
      return { ...base, status: "refused", text: "Mentor can’t help with that request. You can ask about something else, or explore the free learning on this site." };
    }
    const { answer, follow } = parseAnswer(message);
    if (message.stop_reason === "max_tokens") return { ...base, status: "partial", reason: "incomplete", text: answer };
    if (!answer) return { ...base, status: "error", reason: "unreadable", text: "" };
    return { ...base, status: "ok", text: answer, follow_ups: follow, substantive: answer.length >= 20 };
  };
}
