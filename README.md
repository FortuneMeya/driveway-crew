# Driveway Crew
Customers pick a job and a time, and pay a deposit. You manage it all at `/#/admin`.

## Make it yours
Edit `src/config.js` (jobs, prices, deposits) and `[vars]` in `wrangler.toml` (time zone, ZIPs you serve).

## Put it online (Cloudflare)
    npx wrangler login
    npx wrangler d1 create drivewaycrew      # copy database_id into wrangler.toml
    npx wrangler d1 execute drivewaycrew --remote --file=schema.sql
    openssl rand -base64 32                  # DATA_KEY, keep a safe copy
    openssl rand -hex 32                     # ADMIN_TOKEN
    npx wrangler secret put DATA_KEY
    npx wrangler secret put ADMIN_TOKEN
    npx wrangler secret put STRIPE_SECRET_KEY    # test key first; account owner must be 18+
    npx wrangler deploy

In Stripe add a webhook to `https://YOUR-SITE/api/stripe` for `checkout.session.completed`
and `checkout.session.expired`, then `npx wrangler secret put STRIPE_WEBHOOK_SECRET`.

## Test first
In Stripe test mode: add times, book one, pay with 4242 4242 4242 4242, then cancel and check the refund.

## Before real customers
- Add a contact method, privacy policy and refund terms.
- No emails are sent by this app. Check the dashboard daily and contact customers yourself.
- Check local permit and insurance rules. Bin cleaning and car washing may have rules about wastewater.
- If you're under 18, have a parent or guardian run the business and go with you to jobs.

## Tests
    npm test      # Node 22.13+, nothing to install
