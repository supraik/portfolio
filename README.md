# Supratik Mukherjee: portfolio + visitor alerts

A fast personal portfolio with a private, privacy-respecting visitor-observability system:

- **Portfolio:** about, skills, projects (with live GitHub data), experience, education, contact form.
- **Alerts in Gmail:** an email when a real person visits (one per visit, after 3 s on the page). Bots
  are filtered out. A 🔥 follow-up is sent when someone downloads your resume or sends a message.
- **Daily digest** at 09:00 IST, with totals, top pages, referrers, countries and high-intent visits.
- **Private dashboard** at `/dashboard` (password-protected), with charts, live visits, messages and health.
- **Privacy first:** no third-party trackers or fingerprinting (only random first-party IDs), raw IPs never
  stored, Do-Not-Track / Global Privacy Control respected, data deleted after 90 days.
- **₹0:** Cloudflare Workers + D1 + Turnstile, Resend and GitHub Actions, all free tiers. See [COSTS.md](COSTS.md).

Built with Astro on Cloudflare Workers. Technical notes for contributors (and AI assistants) are in [CLAUDE.md](CLAUDE.md).

---

## Contents

1. [Run it on your computer](#1-run-it-on-your-computer)
2. [Edit your content](#2-edit-your-content)
3. [Deploy (first time, ~30 minutes)](#3-deploy-first-time-30-minutes)
4. [Automatic deploys with GitHub Actions](#4-automatic-deploys-with-github-actions)
5. [After deploying: checklist](#5-after-deploying-checklist)
6. [Day-to-day use](#6-day-to-day-use)
7. [Configuration reference](#7-configuration-reference)
8. [Tests](#8-tests)
9. [Troubleshooting](#9-troubleshooting)

---

## 1. Run it on your computer

You need **Node.js 24** (or 22.12+) and **Google Chrome** (used by the tests).

```bash
npm install
cp .env.example .dev.vars        # local secrets (git-ignored); the defaults work for local dev
npm run db:migrate:local         # create the local database
npm run dev                      # open http://localhost:4321
```

In `.dev.vars`, add `TEST_MODE=1` to record alerts in the local database (visible on the dashboard) instead of emailing them.
To try the dashboard locally, create a password hash (see [step 3.6](#36-add-secrets)), put it in `.dev.vars`, and open
<http://localhost:4321/dashboard>.

`npm run preview` builds the real production bundle and serves it with Wrangler. This is the closest match to production.

## 2. Edit your content

**All text lives in one file: [`src/content/site.ts`](src/content/site.ts).** Only write what is true (it should match your resume).
Anything still marked `TODO(supratik)` is highlighted in yellow on the site, so you can't miss it.

- Add, remove or reorder projects: [docs/PROJECTS.md](docs/PROJECTS.md).
- Replace the resume: overwrite `public/Supratik_Mukherjee_Resume.pdf` (keep the file name).
- Changed your name or role? Run `npm run images` to regenerate the social preview image and icons.

---

## 3. Deploy (first time, ~30 minutes)

You'll create three free accounts. **None of them needs a credit card.**

### 3.1 Create accounts

1. **Cloudflare:** <https://dash.cloudflare.com/sign-up>. Verify your email.
   - In the dashboard, open **Workers & Pages** once. Cloudflare asks you to pick a free `workers.dev`
     subdomain (for example `supratik`). Your site will be at
     **`https://supratik-portfolio.<subdomain>.workers.dev`**. Write this URL down: it's your `SITE_URL`.
2. **Resend** (sends the alert emails): <https://resend.com/signup>. **Sign up with `supratiksm10@gmail.com`.**
   The free sender `onboarding@resend.dev` can only email the address you signed up with. That's exactly what we want.
   - Go to **API Keys → Create API key** (permission: *Sending access*). Copy the key (`re_…`).
3. **GitHub:** you already have one. Create a repository and push this folder to it (step 4).

### 3.2 Log in to Cloudflare from your terminal

```bash
npx wrangler login              # opens the browser; click "Allow"
npx wrangler whoami             # shows your account name and Account ID
```

### 3.3 Create the database

```bash
npx wrangler d1 create portfolio-analytics
```

The command prints a `database_id`. Open [`wrangler.jsonc`](wrangler.jsonc) and replace
`00000000-0000-0000-0000-000000000000` with it. Then create the tables:

```bash
npm run db:migrate:remote
```

### 3.4 Create the Turnstile widget (contact-form spam protection)

Cloudflare dashboard → **Turnstile → Add widget**:
- **Widget name:** portfolio contact form
- **Hostname:** `supratik-portfolio.<subdomain>.workers.dev` (also add `localhost` if you want to test locally with real keys)
- **Widget mode:** Managed

You get a **Site Key** (public) and a **Secret Key** (private).

### 3.5 Set your site URL

In [`wrangler.jsonc`](wrangler.jsonc), set `"SITE_URL": "https://supratik-portfolio.<subdomain>.workers.dev"` under `vars`.
This puts the dashboard link in your emails.

### 3.6 Add secrets

Pick a dashboard password (12+ characters, saved in your password manager) and run:

```bash
node scripts/hash-password.mjs "your-long-dashboard-password"
```

It prints four lines: the password hash plus three fresh random secrets. Store each one in Cloudflare
(every command asks you to paste the value):

```bash
npx wrangler secret put DASHBOARD_PASSWORD_HASH     # from the script
npx wrangler secret put SESSION_SIGNING_SECRET      # from the script
npx wrangler secret put IP_HASH_SALT                # from the script
npx wrangler secret put OWNER_OPTOUT_TOKEN          # from the script (keep a copy: you need it in step 5)
npx wrangler secret put RESEND_API_KEY              # re_… from Resend
npx wrangler secret put ALERT_EMAIL_TO              # supratiksm10@gmail.com
npx wrangler secret put TURNSTILE_SECRET_KEY        # Turnstile Secret Key
```

Optional Telegram channel: create a bot with [@BotFather](https://t.me/BotFather), then set
`TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` the same way.

> If the first `secret put` says the Worker doesn't exist yet, run the deploy in 3.7 once and then add the secrets.

### 3.7 Deploy

macOS/Linux/Git Bash:

```bash
export SITE_URL="https://supratik-portfolio.<subdomain>.workers.dev"
export PUBLIC_TURNSTILE_SITE_KEY="<Turnstile Site Key>"
npm run deploy
```

PowerShell:

```powershell
$env:SITE_URL = "https://supratik-portfolio.<subdomain>.workers.dev"
$env:PUBLIC_TURNSTILE_SITE_KEY = "<Turnstile Site Key>"
npm run deploy
```

`npm run deploy` builds the site, applies database migrations and uploads the Worker. Open your URL. 🎉

---

## 4. Automatic deploys with GitHub Actions

[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) runs all tests on every push and pull request.
It deploys automatically when `main`/`master` changes, and **rebuilds daily at 08:00 IST** so GitHub stars and descriptions stay fresh.

1. Push the project to GitHub:
   ```bash
   git remote add origin https://github.com/supraik/<repo-name>.git
   git push -u origin master
   ```
2. Create a Cloudflare API token: **My Profile → API Tokens → Create Token → "Edit Cloudflare Workers" template**.
   Under *Permissions*, also add **Account → D1 → Edit**. Choose your account under *Account Resources* and create it.
3. In GitHub: **Settings → Secrets and variables → Actions**:
   - **Secrets:** `CLOUDFLARE_API_TOKEN` (the token) and `CLOUDFLARE_ACCOUNT_ID` (from `npx wrangler whoami`).
   - **Variables:** `SITE_URL` (your workers.dev URL) and `PUBLIC_TURNSTILE_SITE_KEY` (Turnstile Site Key).
4. Push any commit, or use **Actions → CI / Deploy → Run workflow**.

Worker secrets (step 3.6) live in Cloudflare and are **not** needed in GitHub.

> GitHub pauses scheduled workflows in repositories with no activity for 60 days. If the daily refresh stops,
> push any commit or re-enable it under **Actions**.

---

## 5. After deploying: checklist

- [ ] **Exclude yourself from tracking.** On **every** browser and phone you use, open
      `https://<your-site>/optout/<OWNER_OPTOUT_TOKEN>` once. Your own visits won't be counted or alerted after that.
- [ ] **Dashboard:** open `https://<your-site>/dashboard` and sign in.
- [ ] **Test the email:** Dashboard → Health → **Send test alert**. Check Gmail. The first emails may land in
      **Spam**: mark them **"Not spam"** and add `onboarding@resend.dev` to your contacts.
- [ ] **Real visit test:** open the site in a private window on another device (not opted out). Stay 5+ seconds.
      You should get a "New visit" email within a minute.
- [ ] **Contact form:** send yourself a message. You should get an email you can reply to directly.
- [ ] **Next morning, 09:00 IST:** the daily digest arrives. It also confirms the scheduled jobs work.
- [ ] Share the link on LinkedIn: the preview card uses `og.png`.
- [ ] Optional: run Lighthouse (Chrome DevTools → Lighthouse). It should score 90+ in every category.

---

## 6. Day-to-day use

| You want to… | Do this |
|---|---|
| Update text, projects, experience | Edit `src/content/site.ts`, commit, push. GitHub deploys it. |
| See who visited | `/dashboard` (choose 7 / 30 / 90 days) |
| Fewer emails | Set `ALERT_MODE` to `digest` in `wrangler.jsonc` (digest only) and push |
| Change alert limits | `ALERT_MAX_PER_HOUR` / `ALERT_MAX_PER_DAY` in `wrangler.jsonc` |
| Change the dashboard password | Re-run `hash-password.mjs`, then `npx wrangler secret put DASHBOARD_PASSWORD_HASH` |
| Sign everyone out of the dashboard | Set a new `SESSION_SIGNING_SECRET` |

## 7. Configuration reference

**Secrets** (`npx wrangler secret put NAME`; locally in `.dev.vars`): see [.env.example](.env.example) for every name and what it does.

**Variables** (`vars` in `wrangler.jsonc`):

| Name | Default | Meaning |
|---|---|---|
| `SITE_URL` | `""` | Public URL, used for the dashboard link in emails |
| `ALERT_MODE` | `realtime` | `realtime` (per-visit emails + digest), `digest` (digest only), `both` |
| `ALERT_MAX_PER_HOUR` / `ALERT_MAX_PER_DAY` | 15 / 60 | Real-time alert caps. The rest go into the digest. |
| `INGEST_MAX_EVENTS_PER_DAY` | 12000 | Hard daily cap on stored tracking events (protects D1's free limit) |
| `CONTACT_MAX_PER_DAY` | 20 | Max contact messages accepted per day |
| `RETENTION_DAYS` | 90 | Detailed rows older than this are deleted nightly (daily totals are kept) |
| `HIGH_INTENT_MIN_SECONDS` | 90 | Time on site that counts as "high intent" |

**Build-time** (shell or GitHub Variables): `SITE_URL`, `PUBLIC_TURNSTILE_SITE_KEY`, and optionally `GITHUB_TOKEN`.

What counts as **high intent**: downloading the resume, sending a message, arriving from LinkedIn,
clicking 3+ projects, 90+ seconds on site, or returning within 7 days. Rules are in [`src/lib/intent.ts`](src/lib/intent.ts).

## 8. Tests

```bash
npm test            # unit + integration (Vitest, real local SQLite)
npm run build
npm run test:e2e    # Playwright + axe accessibility checks against the real Worker (needs Chrome)
npm run test:all    # all of the above
npm run check       # TypeScript
```

The end-to-end tests use an isolated database (`.wrangler/e2e-state`) and test-only secrets ([`tests/e2e/e2e.env`](tests/e2e/e2e.env)).
They never send real email and never touch your real data.

## 9. Troubleshooting

| Problem | Fix |
|---|---|
| No alert emails | Dashboard → Health shows the last error. Check that `RESEND_API_KEY` and `ALERT_EMAIL_TO` are set and that `ALERT_EMAIL_TO` is **your Resend sign-up email**. Check Spam. |
| Resend error 403 | The recipient isn't your Resend account email (see above). |
| My own visits trigger alerts | Open your `/optout/<token>` link on that browser/device. |
| Contact form says "unavailable" | `TURNSTILE_SECRET_KEY` is missing, or the widget hostname doesn't match your URL. |
| Contact form verification never appears | `PUBLIC_TURNSTILE_SITE_KEY` wasn't set at build time, or an ad blocker is blocking `challenges.cloudflare.com`. |
| GitHub Action fails at "Check deploy configuration" | The log says which secret, variable or `database_id` is missing. |
| A new server route (API/page with `prerender = false`) returns 404 | Add its path to `assets.run_worker_first` in `wrangler.jsonc`. |
| e2e tests fail with `EPERM` on Windows | A leftover `workerd.exe` is running. Close it in Task Manager and retry. |
