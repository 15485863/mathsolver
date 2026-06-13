"use strict";

/* ----------------------------- Settings store ---------------------------- */

const LS = {
  provider: "mt_provider",
  key: "mt_apikey",
  model: "mt_model",
};

const DEFAULT_MODELS = {
  gemini: "gemini-2.5-flash",
  claude: "claude-sonnet-4-6",
};

const KEY_HINTS = {
  gemini:
    'Get a free key at <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a>. Gemini works smoothly from the browser.',
  claude:
    'Get a key at <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener">console.anthropic.com</a>. Calls go direct from your browser (opt-in header included).',
};

// Built-in config shipped with the app (edit config.js). Acts as the default.
const BUILT_IN = window.MATH_TUTOR_CONFIG || { provider: "gemini", apiKey: "", model: "" };

const STEP_DELIM = "%%%";

const el = (id) => document.getElementById(id);

function loadSettings() {
  // Show whatever override is currently active (or built-in as the visible default).
  const provider = localStorage.getItem(LS.provider) || BUILT_IN.provider || "gemini";
  el("provider").value = provider;
  el("apiKey").value = localStorage.getItem(LS.key) || "";
  el("model").value = localStorage.getItem(LS.model) || "";
  el("model").placeholder = DEFAULT_MODELS[provider];
  el("keyHint").innerHTML = KEY_HINTS[provider];
}

function saveSettings() {
  localStorage.setItem(LS.provider, el("provider").value);
  const k = el("apiKey").value.trim();
  if (k) localStorage.setItem(LS.key, k);
  else localStorage.removeItem(LS.key);
  localStorage.setItem(LS.model, el("model").value.trim());
  el("settings").classList.add("hidden");
  flash(el("saveSettings"), "Saved ✓");
}

// Effective config. Resolution order:
//   1. A user override key (Advanced menu) → direct mode with that key.
//   2. Built-in backend mode → calls the serverless function (key stays on server).
//   3. Built-in direct key → direct mode with the shipped key.
function currentConfig() {
  const overrideKey = localStorage.getItem(LS.key);
  if (overrideKey) {
    const provider = localStorage.getItem(LS.provider) || BUILT_IN.provider || "gemini";
    return {
      mode: "direct",
      provider,
      key: overrideKey,
      model: localStorage.getItem(LS.model) || DEFAULT_MODELS[provider],
    };
  }
  if (BUILT_IN.mode === "backend" && BUILT_IN.backendUrl) {
    return {
      mode: "backend",
      backendUrl: BUILT_IN.backendUrl,
      provider: BUILT_IN.provider || "gemini",
      key: "(server)", // sentinel: a key exists, just not in the browser
      model: BUILT_IN.model || "",
    };
  }
  const provider = BUILT_IN.provider || "gemini";
  return {
    mode: "direct",
    provider,
    key: BUILT_IN.apiKey || "",
    model: BUILT_IN.model || DEFAULT_MODELS[provider],
  };
}

/* ------------------------------- LLM calls ------------------------------- */

// High-level requests used by the UI. These pick backend vs direct automatically.
async function requestSolve(problem) {
  const cfg = currentConfig();
  if (cfg.mode === "backend") {
    return callBackend(cfg.backendUrl, { task: "solve", problem, model: cfg.model || undefined });
  }
  return callLLM(SOLVE_SYSTEM, `Problem:\n${problem}`);
}

async function requestCheck(problem, answer) {
  const cfg = currentConfig();
  if (cfg.mode === "backend") {
    return callBackend(cfg.backendUrl, {
      task: "check",
      problem,
      answer,
      model: cfg.model || undefined,
    });
  }
  return callLLM(CHECK_SYSTEM, `Problem:\n${problem}\n\nStudent's proposed answer:\n${answer}`);
}

// Backend mode: POST the task to the serverless function; the key stays server-side.
async function callBackend(url, payload) {
  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error("Couldn't reach the server. Is the backend deployed?");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Server error (${res.status}).`);
  if (!data.text) throw new Error(data.error || "Empty response from server.");
  return data.text;
}

// Direct mode: call the provider straight from the browser with a client-side key.
async function callLLM(systemPrompt, userPrompt) {
  const { provider, key, model } = currentConfig();
  if (!key)
    throw new Error(
      "No API key configured. The app has no built-in key yet — open ⚙️ Advanced to add your own."
    );

  if (provider === "gemini") return callGemini(model, key, systemPrompt, userPrompt);
  return callClaude(model, key, systemPrompt, userPrompt);
}

async function callGemini(model, key, systemPrompt, userPrompt) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(key)}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: "user", parts: [{ text: userPrompt }] }],
      generationConfig: { temperature: 0.2 },
    }),
  });

  if (!res.ok) throw new Error(await readError(res));
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") || "";
  if (!text) throw new Error("Empty response from Gemini.");
  return text;
}

async function callClaude(model, key, systemPrompt, userPrompt) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify({
      model,
      max_tokens: 2048,
      temperature: 0.2,
      system: systemPrompt,
      messages: [{ role: "user", content: userPrompt }],
    }),
  });

  if (!res.ok) throw new Error(await readError(res));
  const data = await res.json();
  const text = data?.content?.map((b) => b.text || "").join("") || "";
  if (!text) throw new Error("Empty response from Claude.");
  return text;
}

async function readError(res) {
  let detail = "";
  try {
    const j = await res.json();
    detail = j?.error?.message || JSON.stringify(j);
  } catch {
    detail = await res.text();
  }
  return `API error (${res.status}): ${detail}`;
}

/* -------------------------------- Prompts -------------------------------- */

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

/* ------------------------------ Solve flow ------------------------------- */

let lastProblem = "";
let solveSteps = [];
let solveShown = 0;

function splitSegments(text) {
  return text
    .split(new RegExp(`^\\s*${STEP_DELIM}\\s*$`, "m"))
    .map((s) => s.trim())
    .filter(Boolean);
}

async function doSolve() {
  const problem = el("problem").value.trim();
  if (!problem) return alert("Type a problem first.");
  lastProblem = problem;

  el("solutionCard").classList.remove("hidden");
  el("nextStepRow").classList.add("hidden");
  setBusy(el("solveBtn"), true, "Solving…");
  el("solution").innerHTML = "<span class='spinner'></span> Thinking…";
  el("stepProgress").textContent = "";

  try {
    const out = await requestSolve(problem);
    solveSteps = splitSegments(out);
    solveShown = solveSteps.length > 1 ? 1 : solveSteps.length;
    renderSteps();
    if (solveSteps.length > 1) el("nextStepRow").classList.remove("hidden");
  } catch (e) {
    solveSteps = [];
    el("solution").innerHTML = `<span class="error-msg">${escapeHtml(e.message)}</span>`;
  } finally {
    setBusy(el("solveBtn"), false, "Solve it for me");
  }
}

function isFinalSegment(i) {
  return i === solveSteps.length - 1 && /final answer/i.test(solveSteps[i]);
}

function renderSteps() {
  const node = el("solution");
  node.innerHTML = "";
  for (let i = 0; i < solveShown; i++) {
    const final = isFinalSegment(i);
    const wrap = document.createElement("div");
    wrap.className = "step";
    const label = final ? "✓ Final answer" : `Step ${i + 1}`;
    wrap.innerHTML = `<div class="step-num${final ? " final" : ""}">${label}</div><div class="step-body"></div>`;
    wrap.querySelector(".step-body").innerHTML = marked.parse(solveSteps[i]);
    node.appendChild(wrap);
  }
  renderMath(node);
  updateStepUI();
}

function updateStepUI() {
  const total = solveSteps.length;
  el("stepProgress").textContent = total > 1 ? `· step ${solveShown} of ${total}` : "";
  if (solveShown >= total) el("nextStepRow").classList.add("hidden");
}

function nextStep() {
  if (solveShown < solveSteps.length) {
    solveShown++;
    renderSteps();
    el("solution").lastElementChild?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

function showAllSteps() {
  solveShown = solveSteps.length;
  renderSteps();
}

async function doReveal() {
  if (!lastProblem) return;
  el("solutionCard").classList.remove("hidden");
  el("solutionCard").scrollIntoView({ behavior: "smooth" });
  setBusy(el("revealBtn"), true, "Loading…");
  el("solution").innerHTML = "<span class='spinner'></span> Working it out…";
  try {
    const out = await requestSolve(lastProblem);
    solveSteps = splitSegments(out);
    solveShown = solveSteps.length; // reveal everything when giving up
    renderSteps();
    el("nextStepRow").classList.add("hidden");
  } catch (e) {
    el("solution").innerHTML = `<span class="error-msg">${escapeHtml(e.message)}</span>`;
  } finally {
    setBusy(el("revealBtn"), false, "I give up — show the full solution");
  }
}

/* ------------------------------ Check flow ------------------------------- */

let hints = [];
let hintsShown = 0;
let lastVerdict = "";

async function doCheck() {
  const problem = el("problem").value.trim();
  const answer = el("myAnswer").value.trim();
  if (!problem) return alert("Type a problem first.");
  if (!answer) return alert("Type your answer to check.");
  lastProblem = problem;

  el("feedbackCard").classList.remove("hidden");
  el("revealRow").classList.add("hidden");
  el("hintRow").classList.add("hidden");
  setBusy(el("checkBtn"), true, "Checking…");
  el("verdict").className = "verdict";
  el("verdict").textContent = "";
  el("feedback").innerHTML = "<span class='spinner'></span> Checking your work…";

  try {
    const raw = await requestCheck(problem, answer);
    const parsed = parseCheck(raw);
    lastVerdict = parsed.verdict;
    hints = parsed.hints;
    hintsShown = parsed.verdict === "correct" ? hints.length : Math.min(1, hints.length);
    showVerdict(parsed.verdict);
    renderHints();

    if (parsed.verdict !== "correct") {
      if (hintsShown < hints.length) el("hintRow").classList.remove("hidden");
      el("revealRow").classList.remove("hidden");
    }
  } catch (e) {
    el("verdict").textContent = "";
    el("feedback").innerHTML = `<span class="error-msg">${escapeHtml(e.message)}</span>`;
  } finally {
    setBusy(el("checkBtn"), false, "Check my answer");
  }
}

function parseCheck(raw) {
  const m = raw.match(/VERDICT:\s*(CORRECT|INCORRECT|PARTIAL)/i);
  const verdict = m ? m[1].toLowerCase() : "partial";
  let body = raw;
  const hm = raw.match(/HINTS:\s*([\s\S]*)/i);
  if (hm) body = hm[1].trim();
  else body = raw.replace(/VERDICT:.*/i, "").trim();
  const hints = splitSegments(body);
  return { verdict, hints: hints.length ? hints : [body] };
}

function renderHints() {
  const node = el("feedback");
  node.innerHTML = "";
  const multi = lastVerdict !== "correct" && hints.length > 1;
  for (let i = 0; i < hintsShown; i++) {
    const wrap = document.createElement("div");
    wrap.className = "hint-item";
    const label = multi ? `<div class="hint-label">Hint ${i + 1}</div>` : "";
    wrap.innerHTML = `${label}<div class="hint-body"></div>`;
    wrap.querySelector(".hint-body").innerHTML = marked.parse(hints[i]);
    node.appendChild(wrap);
  }
  renderMath(node);
  if (hintsShown >= hints.length) el("hintRow").classList.add("hidden");
}

function nextHint() {
  if (hintsShown < hints.length) {
    hintsShown++;
    renderHints();
  }
}

function showVerdict(verdict) {
  const v = el("verdict");
  const labels = {
    correct: "✅ Correct!",
    incorrect: "❌ Not quite",
    partial: "⚠️ Partially there",
  };
  v.className = `verdict ${verdict}`;
  v.textContent = labels[verdict] || labels.partial;
}

/* ------------------------------ Rendering -------------------------------- */

function renderMath(node) {
  if (window.renderMathInElement) {
    renderMathInElement(node, {
      delimiters: [
        { left: "$$", right: "$$", display: true },
        { left: "$", right: "$", display: false },
        { left: "\\(", right: "\\)", display: false },
        { left: "\\[", right: "\\]", display: true },
      ],
      throwOnError: false,
    });
  }
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/* ------------------------------- Helpers --------------------------------- */

function setBusy(btn, busy, label) {
  btn.disabled = busy;
  btn.innerHTML = busy ? `<span class="spinner"></span>${label}` : label;
}

function flash(btn, msg) {
  const orig = btn.textContent;
  btn.textContent = msg;
  setTimeout(() => (btn.textContent = orig), 1200);
}

/* --------------------------------- Wire ---------------------------------- */

window.addEventListener("DOMContentLoaded", () => {
  loadSettings();

  el("settingsToggle").addEventListener("click", () =>
    el("settings").classList.toggle("hidden")
  );
  el("provider").addEventListener("change", () => {
    el("model").placeholder = DEFAULT_MODELS[el("provider").value];
    el("keyHint").innerHTML = KEY_HINTS[el("provider").value];
  });
  el("saveSettings").addEventListener("click", saveSettings);
  el("clearKey").addEventListener("click", () => {
    localStorage.removeItem(LS.key);
    localStorage.removeItem(LS.provider);
    localStorage.removeItem(LS.model);
    el("apiKey").value = "";
    loadSettings();
    flash(el("clearKey"), "Reset");
  });

  el("solveBtn").addEventListener("click", doSolve);
  el("nextStepBtn").addEventListener("click", nextStep);
  el("allStepsBtn").addEventListener("click", showAllSteps);
  el("checkBtn").addEventListener("click", doCheck);
  el("nextHintBtn").addEventListener("click", nextHint);
  el("revealBtn").addEventListener("click", doReveal);

  // Only nag for a key if there's no built-in key AND no override.
  if (!currentConfig().key) el("settings").classList.remove("hidden");
});
