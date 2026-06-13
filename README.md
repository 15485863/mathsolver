# 🧮 Math Tutor

A web app that:
- **Solves** a math problem you type in, revealing the worked solution **one step at a time** (or all at once).
- **Checks** an answer you propose and gives *Socratic hints* if it's wrong — **one hint at a time**, gentlest first, without spoiling the solution.
- Has a "show full solution" escape hatch when you give up.

Works with **Google Gemini** or **Anthropic Claude**.

## Two ways to run it

| Mode | Where the key lives | Host |
|------|---------------------|------|
| **Backend** (recommended) | Server-side secret — **never in the browser** | Cloudflare Pages, Vercel, Netlify |
| **Direct** | In `config.js` (public) or each user's browser | Any static host, incl. GitHub Pages |

`config.js` is set to **backend** mode by default. Switch with the `mode` field.

---

## Deploy on Cloudflare Pages (recommended — key stays hidden)

The `functions/` folder is a Cloudflare Pages Function served at `/api/llm`. It holds your key
as a server-side secret and proxies requests to Gemini/Claude. The browser never sees the key.

1. **Push this `math-tutor` folder to a GitHub repo.**
2. In the **Cloudflare dashboard** → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**, pick the repo.
3. Build settings (no build step needed):
   - **Framework preset:** None
   - **Build command:** *(leave empty)*
   - **Build output directory:** `/`  *(or `math-tutor` if the app is in a subfolder of the repo)*
4. **Add your key as an environment variable** → Settings → **Environment variables** → add:
   - `GEMINI_API_KEY` = your key  → click **Encrypt** (makes it a secret)
   - *(optional)* `GEMINI_MODEL` = `gemini-2.5-flash`
   - *(for Claude instead)* `ANTHROPIC_API_KEY` = your key, and `PROVIDER` = `claude`
5. **Deploy.** Your site is live at `https://<project>.pages.dev`. Visitors need no key of their own.

> ⚠️ Make sure `config.js` has `mode: "backend"` and `apiKey: ""`. The key belongs only in the
> Cloudflare env var, never in `config.js` (which is public).

### Test the function locally first (optional)

```bash
cd math-tutor
cp .dev.vars.example .dev.vars        # then put your key in .dev.vars
npx wrangler pages dev . --compatibility-date=2024-01-01
# visit the URL it prints; /api/llm runs locally with your key
```

`.dev.vars` is gitignored so your local key won't be committed.

---

## Run it locally (direct mode, no backend)

The plain static server can't run the Cloudflare function. To test the UI without the backend,
set `mode: "direct"` in `config.js` and either paste a key into `apiKey`, or use ⚙️ **Advanced**:

```bash
cd math-tutor
python3 -m http.server 8000   # visit http://localhost:8000
```

- **Gemini key:** https://aistudio.google.com/apikey
- **Claude key:** https://console.anthropic.com/settings/keys

An Advanced override is stored only in your browser's `localStorage`. The Advanced panel
auto-opens only when no key is available from any source.

---

## Host on GitHub Pages (direct mode only)

GitHub Pages serves static files only — it **can't run the `functions/` backend**. So on Pages you
must use **direct mode**, which means either each visitor brings their own key (via Advanced), or you
hardcode a key in `config.js` knowing it's **public** (use a strictly quota-limited key). For a public
site, prefer Cloudflare Pages above.

1. Push the `math-tutor` folder to a repo.
2. Repo → **Settings → Pages** → Source: **Deploy from a branch**, branch `main`, folder `/`.
3. Set `mode: "direct"` in `config.js`. Site appears at `https://<you>.github.io/<repo>/`.

---

## Files

| File | Purpose |
|------|---------|
| `index.html` | Markup + CDN libs (KaTeX for math, marked for markdown) |
| `config.js`  | Mode + provider/model (and direct-mode key, if used) |
| `app.js`     | Routing (backend vs direct), API calls, step/hint reveal |
| `style.css`  | Dark theme styling |
| `functions/api/llm.js` | **Cloudflare Pages Function** — holds the key, proxies to the model |
| `.dev.vars.example` | Template for local `wrangler` secrets |

## Notes
- Math is rendered with KaTeX; the model is told to emit `$...$` / `$$...$$`.
- The "check" prompt forces a `VERDICT:` + `HINTS:` format, hints separated by `%%%`, and explicitly
  forbids revealing the answer.
- The system prompts exist in **two** places — `app.js` (direct mode) and `functions/api/llm.js`
  (backend mode). Keep them in sync if you edit one.
- Default models: `gemini-2.5-flash` and `claude-sonnet-4-6`.
- When you change `app.js`/`config.js`, bump the `?v=` number on their `<script>` tags in
  `index.html` so browsers don't serve a cached copy.
