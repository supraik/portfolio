# CLAUDE.md — Supratik's portfolio + visitor observability

## Purpose
Personal developer portfolio for Supratik Mukherjee (backend engineer), plus a private
visitor-observability system: per-session email alerts, a daily digest, stored events,
and a password-protected dashboard. **Everything must stay on free tiers.**

## Stack (approved 2026-12-06)
- **Astro 7** (static-first; zero client JS by default) with `@astrojs/cloudflare` 14.
- **Cloudflare Workers + static assets** (one Worker serves pages, API, dashboard, crons).
- **D1** (SQLite) for events/sessions; **Cron Triggers** for digest + retention.
- **Alerts:** email to Gmail via **Resend** free tier (sender `onboarding@resend.dev`,
  which may only send to the Resend account's own address). Telegram is an optional
  second channel (enabled only if its env vars are set).
- **Turnstile** for contact-form spam protection.
- Free-tier limits and their sources: see `COSTS.md`.

## Commands
| | |
|---|---|
| `npm run dev` | `wrangler types` + `astro dev` (workerd runtime, local D1) |
| `npm run build` | fetch GitHub repos (cached fallback; `SKIP_GITHUB_FETCH=1` for offline) + production build into `dist/` |
| `npm run preview` | build + `wrangler dev` (closest to production) |
| `npm run check` | `astro check` (types) |
| `npm test` | Vitest unit/integration tests |
| `npm run test:e2e` | Playwright + axe tests against the real Worker (`wrangler dev`, isolated D1 in `.wrangler/e2e-state`, env from `tests/e2e/e2e.env`). Needs `npm run build` first; uses installed Chrome |
| `npm run test:all` | unit tests → build → e2e |
| `npm run db:migrate:local` / `:remote` | apply D1 migrations |
| `npm run types` | regenerate `worker-configuration.d.ts` after editing `wrangler.jsonc` |
| `npm run images` | regenerate `public/og.png`, `apple-touch-icon.png`, `favicon.ico` from `site.ts` (name/role) |
| `npm run deploy` | build + remote D1 migrations + `wrangler deploy` (needs `SITE_URL`, `PUBLIC_TURNSTILE_SITE_KEY` in env) |

## Directory map
- `src/content/site.ts` — **all personal content**. Components must read from here only.
- `src/data/github.json` — build-time cache of public repos (fallback if the API fails).
- `src/pages/` — prerendered pages; `src/pages/api/*` and `src/pages/dashboard/*` export
  `prerender = false` (server-rendered on the Worker).
- `src/lib/` — server logic (bot filter, throttle, intent scoring, hashing, notifiers, db, cron).
- `src/worker.ts` — Worker entry: Astro `handle` for fetch + our `scheduled` handler.
- `migrations/` — D1 SQL migrations. `tests/` — Vitest. `scripts/` — build/helper scripts.
- `docs/PROJECTS.md` — owner manual for adding/removing projects.

## Architecture: tracking pipeline
client `public/t.js` (sendBeacon, DNT/GPC + owner opt-out respected)
→ `POST /api/track` (validate, bot filter, rate limit, enrich from `request.cf`, hash IP)
→ D1 (`events`, `sessions`, `visitors`)
→ `ctx.waitUntil(notify)` — one alert per session after ≥3 s visible; global hourly/daily caps;
  overflow goes to the digest
→ crons: daily digest (09:00 IST) and retention cleanup (`RETENTION_DAYS`, default 90).

Contact form: `ContactForm.astro` (lazy-loads Turnstile) → `POST /api/contact` → `src/lib/contact.ts`.
Contact alerts bypass the visit-alert caps but have their own `CONTACT_MAX_PER_DAY`. In TEST_MODE the
Turnstile dummy token `XXXX.DUMMY.TOKEN.XXXX` passes offline; e2e stubs the Turnstile script.

Routing: `wrangler.jsonc` `assets.run_worker_first` sends only `/api/*`, `/optout/*`, `/dashboard*`
to the Worker; everything else (incl. unknown URLs → static 404) is served by the free asset layer.
**Add new dynamic routes to that list** or browsers will get the static 404.

Local cron trigger (wrangler dev): `GET /cdn-cgi/local/scheduled?cron=30+3+*+*+*` (the explorer API
alternative returns 502 "owner unavailable" for a while after boot — avoid it).
Kill stray `workerd.exe` processes if e2e fails with EPERM on `.wrangler/e2e-state`.

Gotchas: `returning` is a reserved word in SQLite (column is `repeat_visitor`). Playwright's headless
UA and `navigator.webdriver` are treated as bots — e2e tests use `asRealVisitor()` + `REAL_UA`.

Bindings are accessed with `import { env } from 'cloudflare:workers'`;
`request.cf` via `Astro.request.cf`; `waitUntil` via `Astro.locals.cfContext`.

## Conventions (must follow)
- **No invented content.** Only the resume (`supratik_backend.pdf`, git-ignored; served copy in
  `public/Supratik_Mukherjee_Resume.pdf`) and facts Supratik confirmed. Unknowns get
  `TODO(supratik): ...` and are listed below.
- **No secrets in client code or commits.** Secrets live in `.dev.vars` (local) and Worker
  secrets (prod). Document every new variable in `.env.example`.
- **Privacy:** never store raw IPs, no fingerprinting, respect DNT/GPC.
- **Tracking must never break the page:** client code fails silently; API returns fast.
- **Fail safe on quotas:** prefer hard stops; never enable anything billable.
- **Commits:** one conventional commit per phase/feature. **No AI attribution**
  (no "Co-Authored-By: Claude", no "Generated with Claude Code"). Never force-push.
- Times shown to the owner are in **IST (Asia/Kolkata)**; stored as UTC ISO strings.

## Phases
1. ✅ Scaffold + content
2. ✅ Design + sections
3. ✅ GitHub integration (daily refresh = scheduled GitHub Actions deploy, added in phase 9)
4. ✅ Tracking endpoint + storage
5. ✅ Notifications (email via Resend, optional Telegram, caps, digest, TEST_MODE)
6. ✅ Dashboard (login, tiles, charts, live visits, health + test alert)
7. ✅ Contact form (`/api/contact`: honeypot + fill-time trap, Turnstile, per-IP + daily caps, reply-to alert, dashboard Messages)
8. ✅ SEO / performance / accessibility (canonical, OG/Twitter, Person JSON-LD, robots.txt, icons, `_headers`; Lighthouse mobile 100/100/100/100 on / and /privacy/)
9. ✅ Deployment (GitHub Actions: test → migrate → deploy on main/master + daily 08:00 IST rebuild), README, COSTS

## Open TODOs / questions for Supratik
- Procol internship: location and 1–3 shareable bullets.
- Hero pitch: draft in `site.ts`, needs review.
- Skills: no DevOps/Cloud skills on the resume (group named "Tools & Infra" for now).
- GitHub repo for this project: new repo, or replace existing `supraik/portfolio`?
- Cloudflare + Resend accounts to be created at deploy time (README will guide).
- Contact blurb in `site.ts` (`contactBlurb`) is a draft, needs review.
