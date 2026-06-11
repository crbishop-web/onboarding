# Netlify Signup → Airtable + ActiveCampaign

A self-contained replacement for the Jotform → Zapier pipeline. One static
form page, one serverless function, no third-party automation tools.

## How it works

```
Visitor fills form (index.html)
        │  POST /.netlify/functions/signup
        ▼
Netlify Function (signup.js)
        ├──► Airtable API   (creates a record)
        └──► ActiveCampaign (creates/updates contact, adds to list, applies tag)
                  └──► your future AC automation handles Kajabi
```

API keys live only in Netlify environment variables — they never appear in
the browser.

## Setup

### 1. Gather credentials

**Airtable**
- Create a Personal Access Token at https://airtable.com/create/tokens
  - Scope: `data.records:write`, access to your base
- Base ID: open your base, the URL contains `appXXXXXXXXXXXXXX`
- Table name: exactly as it appears in Airtable (e.g. `Signups`)
- Make sure the table has columns matching the field names in `signup.js`:
  `Name`, `Email`, `Pronoun`, `Phone`, `Market Center`, `Dual Career Agent`, `Signup Date`
  (or edit the field names in the function to match your existing columns)

**ActiveCampaign**
- Settings → Developer: copy your **API URL** and **API Key**
- Optional: the numeric **List ID** (visible in the URL when viewing a list)
- Optional: a numeric **Tag ID** — tagging on signup is usually the cleanest
  trigger for your future Kajabi automation

### 2. Deploy to Netlify

Option A — drag and drop won't work here because functions need a build, so
use Git or the CLI:

```bash
# Netlify CLI
npm install -g netlify-cli
cd signup-app
netlify init        # link or create a site
netlify deploy --prod
```

Or push this folder to a GitHub repo and connect it in the Netlify dashboard
(no build command needed; publish directory `.`).

### 3. Set environment variables

In Netlify: Site settings → Environment variables → Add:

| Variable           | Value                                  |
|--------------------|----------------------------------------|
| `AIRTABLE_TOKEN`   | your Airtable PAT                      |
| `AIRTABLE_BASE_ID` | `appXXXXXXXXXXXXXX`                    |
| `AIRTABLE_TABLE`   | `Onboarding` (or your table name)         |
| `AC_API_URL`       | `https://youraccount.api-us1.com`      |
| `AC_API_KEY`       | your ActiveCampaign API key            |
| `AC_LIST_ID`       | (optional) numeric list ID             |
| `AC_TAG_ID`        | (optional) numeric tag ID              |

Redeploy after adding variables.

### 4. Test locally (optional)

```bash
netlify dev
# opens http://localhost:8888 with the function running
```

Create a `.env` file from `.env.example` for local testing — never commit it.

## Notes

- **Spam protection**: a honeypot field silently drops bot submissions. If
  spam becomes a problem later, Netlify also supports reCAPTCHA, or you can
  add Cloudflare Turnstile.
- **Google Contacts**: dropped from this pipeline intentionally. If you still
  need it, the Google People API requires OAuth, which is a bigger lift — an
  alternative is a periodic export from Airtable.
- **Partial failures**: if one of the two systems errors, the visitor still
  sees success and the failure is logged in Netlify → Functions → signup logs,
  so you can backfill manually.
