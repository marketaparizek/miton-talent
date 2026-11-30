# Portfolio open roles

What Miton's portfolio is hiring, refreshed every Monday, at
`/admin/portfolio`. It replaces the hand-built claude.ai artifact "Miton
Portfolio Hiring", which was accurate but cost an afternoon a week and left no
history behind.

It lives in Miton Talent and not in Alister, by the rule in
[miton-layer-architecture.md](miton-layer-architecture.md): **which companies
are "the portfolio" is Miton's own list**, and so is the decision to watch it.
Alister holds facts about the whole market; this is Miton looking at 44 named
companies. Nothing here reads from or writes to Alister.

## What a reader gets

* **Open roles now**, with function, country, city and a link to the posting.
* **Who is hiring**, a tile per company with the technical share in the bar.
* **Changes this week**: what opened, what closed, who started hiring, who went
  quiet.
* **Read before you trust a zero**: which pages were actually read this run,
  which refused us, which were read by the model rather than an API.

## How a run works

`scripts/scrape_portfolio.py` (cron, Mondays 06:10) or the "Run the scrape now"
button on the page.

1. **Read** each company's careers page. An ATS with a public board is read
   through its API (Recruitee, Ashby, SmartRecruiters, Personio, Recruitis,
   StartupJobs, Greenhouse, Lever, Workable). Anything else is fetched as HTML
   and read by Claude, which is told to list only what is open and to treat an
   open-application form as not a role. If an ATS board 404s, the page itself is
   read instead and the run says so.
   An HTML page whose readable text (with the URL, prompt and model) hashes the
   same as the company's **latest** read, when that read was a successful
   model read, is not sent to the model again: the run reuses that answer, and
   `portfolio_company_runs.reused_from_run_id` names the run whose model read
   it is. A reused read counts as a real read (the page was fetched and is
   unchanged), so it diffs and closes like any other. If the latest read
   failed or was blocked, the model is asked again.
2. **Collapse** copies of one requisition. Two rows are one role when the title
   normalises to the same fingerprint *and* they share a posting URL: a board
   that repeats one requisition per city repeats its URL, while two shops hiring
   the same job have two postings. Every city is kept in the role's locations.
   Cross-language copies of one requisition (a German and a Czech version of the
   same job) only merge when a company's `config.aliases` says they are the same.
   A company with `config.requisitions` (Rohlik) goes one step further and
   counts **positions, not postings**: the same job on several country boards,
   in two languages or as a full-time and part-time twin is one requisition.
   `same_job` lists title patterns that are one job; `sites` lists places that
   hire separately, so a shift lead at two warehouses stays two. Ashby's
   "Group career pages" and "Jobs.cz" are channels, not places, and are dropped
   from locations everywhere.
3. **Classify**: function bucket and country from keyword rules; the model is
   asked, in one batched call, only about titles the rules cannot place. Every
   role records which of the two decided it (`fn_source`), so a wrong bucket is
   findable. Technical = Engineering & AI, Data & Analytics, Product & Design.
4. **Match** each role to last week's by identity, not by title
   (`identity.py`). Best first: the board's own posting id (`ats:`), a URL
   that belongs to this one role (`url:`), the normalised title (`heur:`). The
   tier is stored on the role. A posting that keeps its id and changes its
   title stays one role and gains a `title_history` entry.
5. **Diff**: a role seen again keeps its row and its `first_seen_at`; a role
   that is gone gets `closed_at`. Before an opening and a closure are scored,
   they are checked for **relisting**: the same title under a new id in the
   same run, exactly one posting replaced by one at the same place and function,
   or a title that closed less than four weeks ago. Those pairs go to
   `changes.relisted`, not to new or closed, and the new posting keeps the
   original first-seen date. Nothing is merged, so a wrong pair stays visible.

### When the model is down, the run fails, not the companies

A page read by the model that fails because of **our** provider (no credit, a
bad key, an outage, rate limits) is not a company whose page stopped loading.
So:

* before reading anything, a run makes one tiny model call. If the provider
  refuses, the run stops and is recorded as `failed`; nothing is read or written;
* if the provider drops out mid-run, the companies already read are written (an
  ATS board is true whatever the model does), those it could not read get
  `model_unavailable` and keep their roles, and the run is recorded as `failed`;
* the page always serves the last run that finished `done`, so a reader never
  sees "didn't load" for our outage, and a failed run is not a point in the trend;
* the script exits 1 and the log says once what failed. Fix the cause (top up
  credit, fix the key) and run again.

A role first seen in a failed run is never listed as "new" in a later week.

### How old a role is

Every open role carries `open_since`, `age_days` and `open_since_source`;
a closed role in the diff carries `open_days` (time to close).

* `board`: the ATS dated the posting (`posted_at`; Ashby, SmartRecruiters,
  Recruitee, Greenhouse, Lever, Workable, Personio). This reaches back before
  the scraper existed. A requisition takes its oldest posting's date.
* `seen`: no board date, so the first run that saw it (or the job it relisted).
* `before`: already open in the 14 Sep 2026 baseline; the age is a floor.

A repost on the board resets the board's own date; a relisting caught here
(`relisted`) keeps the original.

### The rule that matters

**A page that could not be read closes nothing.** A 403, a timeout, a parse
break or a missing model key leaves last week's roles standing, the company is
marked unread on the page, and its number is labelled as last known. A failed
fetch must never be able to look like a company that stopped hiring, because
that is a conclusion someone would act on.

## Where it is read

* `/admin/portfolio` in this service, for a signed-in Miton person.
* Alister's `/miton` hub draws the same data in its own design. Its API asks
  `GET /api/portfolio/snapshot` with a two-minute token signed with the shared
  `TALENT_HANDOFF_SECRET` and `purpose=portfolio-read`. That token carries no
  identity and cannot open a session here; `talent/auth.py`
  (`verify_service_token`) is the whole gate. This is the only route another
  service may call, and it only ever reads.

## Tables

| Table | One row is |
|---|---|
| `portfolio_companies` | a company in the portfolio: careers URL, adapter, category, the standing caveat |
| `portfolio_runs` | one weekly run and its totals |
| `portfolio_company_runs` | what one run saw at one company: status, adapter, HTTP status, count, error |
| `portfolio_roles` | one requisition, with `first_seen` / `last_seen` / `closed` |

## Adding or fixing a company

The list is seeded from `backend/talent/portfolio/seed_companies.json` and
upserted on every deploy, so an edit there plus a release is enough:

```bash
# after editing the JSON (on the server: load .env first, or it seeds SQLite)
backend/.venv/bin/python scripts/scrape_portfolio.py --seed
```

Per-company knobs live in `config`:

| Key | Effect |
|---|---|
| `board` | the ATS board name when the URL does not carry it (`{"board": "rohlik"}`) |
| `aliases` | merge two fingerprints into one requisition (cross-language copies) |
| `requisitions` | `{"sites": [...], "same_job": [[regex, label], ...]}`: count positions, not postings |
| `manual_check` | `{"date": "YYYY-MM-DD", "roles": 0, "by": "..."}`: a person checked a page we cannot read. `roles` is `0` (nothing open) or the list they saw, `[{"title", "location", "team"}]`. For 28 days that stands in for a read (status `manual`), then the page is unread again |
| `fallback_html` | `false` turns off "if the ATS board fails, read the page" |
| `skip` | do not scrape this company at all |

## Working on it

```bash
cd backend && .venv/bin/python -m pytest -q tests/test_portfolio.py
# read every page, write nothing
scripts/scrape_portfolio.py --dry-run --only rohlik-group,knihobot
# one company, for real
scripts/scrape_portfolio.py --only aim --actor marketa
# no model calls at all (ATS boards only)
scripts/scrape_portfolio.py --no-llm
```

`PORTFOLIO_MODEL` overrides the model used for reading pages and classifying
titles; `PORTFOLIO_CLASSIFY_LLM=0` turns the classifier's model call off and
leaves unknown titles in "Other".

## Known limits

* Roles that never reach a careers page are invisible here. A LinkedIn-only
  posting, a Discord hire or a founder's DM will not appear.
* Eight portfolio companies were merged into the gastro holding Piano Group in
  early 2026 and still show separately, because miton.cz lists them
  separately; they carry `group_name = "Piano Group"`.
* Rohlik's number is positions (68 on 26 Oct 2026 from 93 postings). The
  grouping is by rules, not by Rohlik's own requisition id, which its public
  board does not publish. A new language variant needs a `same_job` pattern.
* The model reads a page as text. It cannot see a board that renders only in a
  browser; such a page is reported as blocked rather than as zero.
