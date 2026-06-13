// Cloudflare Pages Function — served at /api/llm
//
// Holds the API key as a SERVER-SIDE secret (never sent to the browser).
// The frontend POSTs { task, problem, answer?, model? } and gets back { text }.
//
// Set these in the Cloudflare dashboard (Pages project → Settings → Environment variables):
//   GEMINI_API_KEY   (required for Gemini)   — mark as "Secret" / encrypted
//   ANTHROPIC_API_KEY (required for Claude)  — mark as "Secret" / encrypted
//   PROVIDER         (optional) "gemini" (default) or "claude"
//   GEMINI_MODEL     (optional) default "gemini-2.5-flash"
//   CLAUDE_MODEL     (optional) default "claude-sonnet-4-6"
//
// The system prompts live here (server-side) so this endpoint can ONLY be used
// as a math tutor — visitors can't repurpose your key as a generic free LLM proxy.
// Keep these two prompts in sync with app.js (direct-mode fallback).

const STEP_DELIM = "%%%";

const SOLVE_SYSTEM = `You are a careful, encouraging math tutor.
Solve the problem the student gives you, broken into clear sequential steps.

Output format rules (follow EXACTLY):
- Put each step on its own, separated by a line containing only "${STEP_DELIM}".
- Do NOT number the steps yourself (the app numbers them).
- Each step should be one coherent idea, short enough to read at a glance.
- Use LaTeX for math: inline as $...$ and display as $$...$$.
- The LAST segment must be the final answer, starting with "**Final answer:**".
- If the problem is ambiguous or unsolvable, return a single segment explaining why.`;

const CHECK_SYSTEM = `You are a careful, encouraging math tutor helping a student learn.
You will be given a math problem and the STUDENT'S proposed answer.

First, silently solve the problem yourself. Do NOT show that work.

Then respond with EXACTLY this format and nothing else:

VERDICT: <one of: CORRECT, INCORRECT, PARTIAL>
HINTS:
<hint 1>
${STEP_DELIM}
<hint 2>
${STEP_DELIM}
<hint 3>

Rules:
- If CORRECT: return a SINGLE hint segment that briefly confirms and notes what made the approach sound. No "${STEP_DELIM}".
- If INCORRECT or PARTIAL: give 2-3 hint segments, separated by a line containing only "${STEP_DELIM}".
  Order them from gentlest nudge to most specific, so revealing them one at a time gradually helps.
  Each points toward the TYPE of mistake or the concept to revisit
  (e.g. "double-check the sign when you moved terms across", "did you consider both roots?").
- NEVER reveal the correct final answer, and never give a full step-by-step solution.
- Do not state what the answer "should be." Nudge, don't tell.
- Use LaTeX ($...$) for any math. Keep each hint short and kind.`;

const MAX_LEN = 4000;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export async function onRequestPost(context) {
  const { request, env } = context;

  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ error: "Invalid JSON body." }, 400);
  }

  const { task, problem, answer, model } = payload || {};

  // Validate
  if (task !== "solve" && task !== "check") {
    return json({ error: 'task must be "solve" or "check".' }, 400);
  }
  if (typeof problem !== "string" || !problem.trim()) {
    return json({ error: "problem is required." }, 400);
  }
  if (problem.length > MAX_LEN || (answer && String(answer).length > MAX_LEN)) {
    return json({ error: "Input too long." }, 413);
  }
  if (task === "check" && (typeof answer !== "string" || !answer.trim())) {
    return json({ error: "answer is required for check." }, 400);
  }

  const provider = (env.PROVIDER || "gemini").toLowerCase();
  const system = task === "solve" ? SOLVE_SYSTEM : CHECK_SYSTEM;
  const user =
    task === "solve"
      ? `Problem:\n${problem}`
      : `Problem:\n${problem}\n\nStudent's proposed answer:\n${answer}`;

  try {
    let text;
    if (provider === "claude") {
      text = await callClaude(env, model, system, user);
    } else {
      text = await callGemini(env, model, system, user);
    }
    return json({ text });
  } catch (e) {
    return json({ error: e.message || "Upstream error." }, 502);
  }
}

async function callGemini(env, model, system, user) {
  const key = env.GEMINI_API_KEY;
  if (!key) throw new Error("Server missing GEMINI_API_KEY.");
  const m = model || env.GEMINI_MODEL || "gemini-2.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    m
  )}:generateContent?key=${encodeURIComponent(key)}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: user }] }],
      generationConfig: { temperature: 0.2 },
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || `Gemini ${res.status}`);
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") || "";
  if (!text) throw new Error("Empty response from Gemini.");
  return text;
}

async function callClaude(env, model, system, user) {
  const key = env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("Server missing ANTHROPIC_API_KEY.");
  const m = model || env.CLAUDE_MODEL || "claude-sonnet-4-6";

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: m,
      max_tokens: 2048,
      temperature: 0.2,
      system,
      messages: [{ role: "user", content: user }],
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || `Claude ${res.status}`);
  const text = data?.content?.map((b) => b.text || "").join("") || "";
  if (!text) throw new Error("Empty response from Claude.");
  return text;
}
