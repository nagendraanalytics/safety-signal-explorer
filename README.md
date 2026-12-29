# Safety signal explorer

See which side effects are reported more often with one drug than with other drugs, using public FDA adverse event reports from [openFDA](https://open.fda.gov/data/faers/).

**Proof of concept.** Not validated for regulatory or clinical use. A signal means "look closer", not "this drug caused it".

## What it does

- Scores up to 300 reactions per drug: reporting odds ratio (ROR) with 95% range, proportional reporting ratio (PRR) and chi-squared
- Compares two drugs side by side
- Shows reports by year, for the drug and for each reaction
- Keeps a signal log with status and notes, in the visitor's own browser only
- Downloads results and the log as CSV

A reaction is a signal when it has at least 3 reports, PRR of 2 or more, chi-squared of 4 or more, and an ROR range that stays above 1.

## How it is built

| Part | Where | Job |
|---|---|---|
| Page | GitHub Pages | The whole app. Works by itself by asking openFDA directly |
| Server (optional) | Cloudflare Worker, in `worker/` | Asks openFDA for everyone and saves the answers |
| Database (optional) | Cloudflare D1 | Holds saved openFDA counts for a week, and the most looked-up drugs. No notes or personal data |

## Put it live

1. **Settings**, then **Pages**, then **Deploy from a branch**, `main`, `/ (root)`.
2. The app is live at `https://nagendraanalytics.github.io/safety-signal-explorer/`.

## Add the server and database

1. In the [Cloudflare dashboard](https://dash.cloudflare.com), open **Workers & Pages**, choose **Create** and import this repository.
2. Name it `safety-signal-explorer` and set the root directory to `worker`. Keep the default deploy command, `npx wrangler deploy`. Cloudflare creates the database on the first deploy, and the Worker creates its own tables.
3. Open the Worker's address. It should show `"database":true`.
4. Recommended: get a free [openFDA key](https://open.fda.gov/apis/authentication/) and add it under **Settings**, **Variables and Secrets** as a secret named `OPENFDA_KEY`. Without it, everyone shares one limit of 1,000 requests a day.
5. Put the Worker's address in `SERVER` at the top of `src/app.js`, run `python3 build.py` and commit.

Never put a key in a file here.

## Change it

- `src/core.js`: openFDA queries and scores, shared by the page and the Worker
- `src/app.js` and `src/template.html`: the page
- `src/sample.json`: the saved example, from openFDA data to 28 October 2026
- Run `python3 build.py` after any change, and commit `index.html` too
- Test with `node --test "tests/*.mjs"`
