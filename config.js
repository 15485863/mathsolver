// =============================================================================
//  App configuration.
//
//  TWO ways to supply the API key:
//
//  (A) BACKEND mode  — RECOMMENDED for a public site (Cloudflare Pages).
//      The key lives in a server-side secret, never in the browser.
//      Set mode:"backend" below, deploy the functions/ folder, and put your key
//      in the Cloudflare dashboard as the GEMINI_API_KEY environment variable.
//      Leave apiKey:"" here.
//
//  (B) DIRECT mode   — for local dev or a pure-static host (GitHub Pages).
//      Set mode:"direct" and paste a key into apiKey below. NOTE: that key is
//      PUBLIC once deployed (anyone can read it in devtools), so only do this
//      with a tightly quota-limited key.
//
//  Either way, the ⚙️ Advanced menu still lets an individual user override with
//  their own key in their own browser.
// =============================================================================

window.MATH_TUTOR_CONFIG = {
  mode: "backend",          // "backend" (key hidden server-side) or "direct"
  backendUrl: "/api/llm",   // used when mode === "backend"

  provider: "gemini",       // "gemini" or "claude"
  apiKey: "",               // used ONLY in direct mode (leave "" for backend mode)
  model: "",                // optional; "" = provider default
};
