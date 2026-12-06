# Managing projects on your portfolio

This guide shows how to add, remove, reorder or hide projects.
You only ever edit **one file**: [`src/content/site.ts`](../src/content/site.ts).
You never need to touch components or styles.

The site has two kinds of project entries:

| Kind | Where it shows | What you write | What comes from GitHub automatically |
|---|---|---|---|
| **Featured project** | Large cards at the top of "Projects" | Name, stack, date, summary, bullet points, links | Star count, last-updated date (if `repo` is set) |
| **GitHub card** | Smaller cards under "More on GitHub" | Only the repo name | Description, language, stars, last updated |

> Rule: only write things that are true and that you can back up in an interview.
> Bullet points for featured projects should match your resume.

---

## 1. Add a featured project

1. Open `src/content/site.ts` and find `featuredProjects`.
2. Copy an existing entry and edit it. Order in the list = order on the page.

```ts
{
  repo: 'my-new-repo',            // exact GitHub repo name (optional; omit for non-GitHub work)
  name: 'My New Project',          // display name
  stack: ['Go', 'PostgreSQL', 'Redis'],
  date: 'Mar 2027',
  summary: 'One sentence: what it is and why it matters.',
  highlights: [
    'Bullet 1 — what you built, how, and the measurable result.',
    'Bullet 2 — ...',
  ],
  links: [
    { label: 'GitHub', href: 'https://github.com/supraik/my-new-repo' },
    { label: 'Live demo', href: 'https://...' },   // optional
  ],
},
```

3. If you set `repo`, also make sure that repo is **not** listed in `github.showcase`
   (otherwise it appears twice — the build warns you about this).
4. Save, then follow **"Publish your change"** below.

## 2. Add a GitHub card (quick way to show a repo)

1. Make sure the repo on GitHub is **public** and has a good **description**
   (Repo page → ⚙ next to "About" → Description). The card text comes from there.
2. In `src/content/site.ts`, add the exact repo name to `github.showcase`:

```ts
export const github = {
  showcase: [
    'http-server-cpp',
    'my-new-repo',      // ← added
    ...
  ],
```

3. Publish your change.

Repo names are case-sensitive and must match GitHub exactly
(e.g. `RAG-based-Medical-Chatbot`, not `rag-based-medical-chatbot`).

## 3. Remove (drop) a project

- **Featured project:** delete its `{ ... }` block from `featuredProjects`.
- **GitHub card:** delete its name from `github.showcase`.
- **Hide a repo everywhere, permanently** (e.g. an old repo you don't want shown even
  if someone adds it later): add its name to `github.hidden`.

Removing a project from the site does **not** delete or change anything on GitHub.

## 4. Reorder projects

Move the entries up or down inside `featuredProjects` or `github.showcase`.
The page uses the same order.

## 5. Promote a GitHub card to a featured project

1. Remove the repo name from `github.showcase`.
2. Add a full entry to `featuredProjects` with `repo: '<name>'` (see section 1).

## 6. Publish your change

```bash
npm run build      # fetches fresh GitHub data and builds the site; fix any errors it prints
npm run preview    # optional: open the printed local URL to check it
git add src/content/site.ts
git commit -m "content: add my-new-repo to projects"
git push           # Cloudflare redeploys automatically after a push
```

GitHub data (stars, descriptions) also refreshes automatically once a day,
so you don't need to redeploy just because a star count changed.

## Troubleshooting

| Problem | Fix |
|---|---|
| Build says `repo "X" not found on GitHub` | Check spelling/case, and that the repo is public. |
| A card has no description | Add a description to the repo on GitHub, then rebuild. |
| A project appears twice | It's in both `featuredProjects` (with `repo`) and `github.showcase` — remove one. |
| GitHub rate-limit error during build | The build falls back to the last saved data. To avoid it, set `GITHUB_TOKEN` (a token with no scopes is enough). |
