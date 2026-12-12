# Costs: why this runs for ₹0

Everything here runs on **free plans with no card on file**. None of these services bills
automatically when you hit a free limit: requests fail or pause instead. On top of that, the
app has its own caps set **below** each free limit.

Limits were checked on 12 Dec 2026. Providers do change them, so re-check the linked pages
once in a while.

| Service | What it does here | Free limit | This project's safeguard |
|---|---|---|---|
| **Cloudflare Workers** (Free) | Serves pages, API, dashboard | 100,000 requests/day; above that, requests get Error 1027 until 00:00 UTC | Static pages and assets come from the asset layer. Only `/api/*`, `/dashboard*` and `/optout/*` run the Worker (`run_worker_first`). |
| Workers **Cron Triggers** | Daily digest + retention cleanup | 5 per account | Uses 2. |
| Workers **subrequests** | Outbound calls per invocation | 50 per invocation | At most 2 per alert (Resend + optional Telegram), plus 1 Turnstile check per contact message. |
| **Workers static assets** | HTML, CSS, JS, images, resume PDF | Free and unlimited | No limit to manage. |
| **Cloudflare D1** (Free) | Visits, sessions, messages | 5 million rows read/day, **100,000 rows written/day**, 500 MB per database, 5 GB per account. Since 1 Sep 2026, queries fail once a daily limit is hit, until 00:00 UTC. | `INGEST_MAX_EVENTS_PER_DAY` (default 12,000) stops tracking writes long before 100k rows. At roughly 5–6 rows written per event (insert, session update, counter, indexes), that is about 72k rows at the cap. Then **90-day retention** deletes old rows. |
| **Cloudflare Turnstile** | Contact-form spam check | Free; unlimited Managed challenges; up to 20 widgets | Uses 1 widget in Managed mode. |
| **Resend** (Free) | Alert + digest emails to Gmail | **100 emails/day, 3,000/month**. Sending pauses at the limit, with no overage billing. `onboarding@resend.dev` can only send to your own account email. | Alerts capped at `ALERT_MAX_PER_HOUR`=15 and `ALERT_MAX_PER_DAY`=60. Overflow goes into the daily digest (1/day). `CONTACT_MAX_PER_DAY`=20. Worst case is about 60 + 20 + 1 digest + a few cap notices, under 100. |
| **Telegram Bot API** (optional) | Second alert channel | Free. Telegram's FAQ cites about 1 message/second per chat. | Disabled unless both Telegram vars are set. Uses the same caps as email. |
| **GitHub** | Code hosting; Actions for CI/deploy and the daily rebuild | Public repos: standard GitHub-hosted runners are free. Private repos (Free plan): 2,000 minutes/month. | One run is about 5–8 minutes (tests + deploy). Daily rebuild plus pushes is well under 2,000 min/month even for a private repo. |
| **GitHub REST API** | Build-time repo data | 60 req/hour unauthenticated, 5,000/hour with a token | 1–2 requests per build. Actions passes its built-in token. Falls back to the committed cache on failure. |

## What happens when a limit is hit

- **Workers daily requests:** the Worker returns errors for the rest of the UTC day. Static pages still load, because asset requests are free and don't count.
- **Our ingest cap (`INGEST_MAX_EVENTS_PER_DAY`):** tracking quietly stops recording for the rest of the UTC day. The page is unaffected. The digest reports how many events were dropped.
- **Alert caps:** you get **one** "alert limit reached" email. Later visits are still stored and appear in the digest and on the dashboard.
- **Resend quota:** sends fail. Failures are logged and shown on the dashboard **Health** panel. Nothing is billed.
- **D1 limits:** writes fail until 00:00 UTC, and errors are logged where possible. Your existing data is not affected.

## Things that would cost money (and are deliberately not used)

- Workers Paid plan, Workers KV/R2/Queues/Analytics Engine beyond free use, Cloudflare Images.
- A custom domain. Optional: the free `*.workers.dev` subdomain works.
- A Resend paid plan or a verified sending domain. Only needed to email people other than yourself.

## Sources

- Cloudflare Workers limits: <https://developers.cloudflare.com/workers/platform/limits/>
- Cloudflare Workers pricing: <https://developers.cloudflare.com/workers/platform/pricing/>
- Cloudflare D1 pricing: <https://developers.cloudflare.com/d1/platform/pricing/>
- D1 free-tier limit enforcement (changelog, 1 Sep 2026): <https://developers.cloudflare.com/changelog/post/2026-09-01-d1-free-tier-limit-enforcement/>
- Cloudflare Turnstile plans: <https://developers.cloudflare.com/turnstile/plans/>
- Resend account quotas and limits: <https://resend.com/docs/knowledge-base/account-quotas-and-limits>
- Resend: `resend.dev` can only send to your own address: <https://resend.com/docs/knowledge-base/403-error-resend-dev-domain>
- Resend pricing: <https://resend.com/pricing>
- Telegram Bot FAQ (rate limits): <https://core.telegram.org/bots/faq#my-bot-is-hitting-limits-how-do-i-avoid-this>
- GitHub Actions billing: <https://docs.github.com/en/billing/managing-billing-for-github-actions/about-billing-for-github-actions>
- GitHub REST API rate limits: <https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api>
