# Subspace Outreach Pipeline

A fully automated cold-outreach pipeline for the Subspace / Vocallabs SDE assignment.

**One input → four stages → outreach email.** A human types a single seed domain; the system does everything after that on its own, pausing once at a safety checkpoint before any email is sent.

```
seed domain
   │
   ├─ 1. Lookalike companies   (Prospeo search-company, matched on NAICS + size)
   ├─ 2. Decision-makers       (Prospeo search-person, C-Suite / VP / Director)
   ├─ 3. Verified work emails   (Prospeo enrich-person reveals the address)
   └─ 4. Personalized outreach  (Brevo transactional email)
              │
        safety checkpoint  ← drafts shown; nothing sends without explicit approval
```

## Why this stack

The assignment's reference tools were Ocean.io → Prospeo → Eazyreach → Brevo. Per the
official FAQ updates, Ocean.io may be swapped for an alternative and **Prospeo replaces
Eazyreach** for email resolution. So:

| Stage | Assignment tool | What this build uses | Why |
| --- | --- | --- | --- |
| Lookalikes | Ocean.io | **Prospeo `search-company`** | Free Ocean.io API access is gated; FAQ allows alternatives |
| Decision-makers | Prospeo | **Prospeo `search-person`** | As specified |
| Work emails | Eazyreach | **Prospeo `enrich-person`** | FAQ: use Prospeo instead of Eazyreach |
| Send | Brevo | **Brevo `/smtp/email`** | As specified |

Apollo.io is wired in as an *optional* Ocean.io alternative (`--apollo`), but its company
search returns `403 API_INACCESSIBLE` on the free plan, so Prospeo is the default engine.

## Engineering details that matter

- **Credit-aware.** `search-person` returns up to 25 people *and their verified-but-masked
  emails* for a single credit. We only spend a reveal credit (`enrich-person`) on senior
  contacts whose email the search already marked `VERIFIED` — no wasted credits.
- **Rate-limit resilient.** Prospeo's free tier 429s aggressively. Every request retries
  with exponential backoff (honoring `Retry-After`), and enrichment is paced, so a busy
  API slows the run instead of crashing it.
- **Targeted discovery.** Lookalikes are matched most-specific-first (NAICS code + employee
  band → industry + size → industry), and people are filtered server-side to
  Founder/Owner, C-Suite, VP, Head, and Director.
- **Safety checkpoint.** Real sends require **both** `--send` and `--approve-send`; a missing
  recipient falls back to `TEST_RECIPIENT_EMAIL` so prospects are never emailed by accident.

## Setup

1. Copy the env template and fill in your keys:
   ```bash
   cp .env.example .env.local
   ```
   ```
   PROSPEO_API_KEY=...        # required
   BREVO_API_KEY=...          # required only when sending
   BREVO_SENDER_EMAIL=...     # a sender VERIFIED in Brevo
   BREVO_SENDER_NAME=Bhavya Tomar
   TEST_RECIPIENT_EMAIL=...   # safe inbox for demo sends
   APOLLO_API_KEY=            # optional, used only with --apollo
   ```
2. Install: `npm install`

> `.env.local` must be saved **without a UTF-8 BOM** or Node's `--env-file` parser will drop
> the first variable.

## CLI (the primary deliverable)

```bash
# Mock run — no API keys needed, great for demoing the flow shape
npm run pipeline -- stripe.com

# Real run — sources companies, people, and verified emails; stops at the checkpoint
npm run pipeline -- stripe.com --real

# Real send — only after Brevo setup below is done
npm run pipeline -- stripe.com --real --send --approve-send --recipient=you@example.com
```

The runner prints every stage, a summary table, and the ready-to-review drafts.

## Web UI

```bash
npm run dev      # http://localhost:3000  → POST /api/pipeline
```

## Brevo setup (required before any email sends)

Brevo blocks sends until two account-level things are done — neither can be set from code:

1. **Authorize the sending IP.** Brevo's *Authorized IPs* security feature returns
   `401 unrecognised IP address` for new IPs. Either add your current IP or turn the feature
   off at <https://app.brevo.com/security/authorised_ips>. (For a live demo on an unknown
   network, turning it off is simplest.)
2. **Verify the sender.** `BREVO_SENDER_EMAIL` must be a verified sender. Ideally use an
   address on your purchased domain (e.g. `hello@bhavyatomar.site`) and authenticate the
   domain (SPF/DKIM) for deliverability; at minimum, verify a single sender in Brevo.

After both are done, the `--send --approve-send` command above will deliver real email.
