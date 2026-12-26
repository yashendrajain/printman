PRINT MAN   /   Deployment and verification

This is an upgrade of the supplied Vercel, Express and Supabase project.
The original green and yellow theme, illustration assets and print flows remain.
Use a staging project first. Upload expiry affects unprinted and paid jobs too.

1. DATABASE AND HOSTING

Back up your existing database. Run setup.sql in the Supabase SQL Editor for the
intended project. The migration is transactional and supports the supplied schema.
Check any pre-existing duplicates before creating unique indexes. It replaces
grants for anonymous and signed-in browser roles on the app tables. All shop
operations must go through the server. Check existing storage policies separately.
The prints bucket must have no public access or permissive browser policies.
Do not enable object versioning or retention on this temporary bucket.

Import the project root, including public, api, lib and vercel.json, into Vercel.
Use Node 22, Other framework, no frontend build, public as the static directory.
Use HTTPS. Configure production and preview separately. Keep these server-only
variables in the hosting secret manager. Generate independent random values,
for example with openssl rand -hex 32.

 SUPABASE_URL             Project URL
 SUPABASE_SERVICE_KEY     Service role key, never expose to the browser
 SESSION_SECRET           At least 32 characters, changing it signs out all shops
 ADMIN_PASSWORD           Separate high-entropy provisioning key
 CRON_SECRET              At least 32 characters, different from the above
 APP_ORIGIN               Exact HTTPS origin without trailing slash

Set APP_ORIGIN to the exact domain users visit. Redirect other domains to it.
Deploy before enabling cleanup. Existing sessions need a new sign-in. The old
shared demo account and demo-print storefront are blocked. Review and disable
the previous demo records and rotate any previously exposed credentials.

Existing owners can sign into /admin.html and complete setup. For a first shop,
POST /api/super/shops from a trusted server with the x-super-key header set to
ADMIN_PASSWORD and JSON fields email, password, name and slug. Use a unique long
password and a lowercase URL code. No browser registration is enabled.
Owner manages profile, prices, expenses and manual payments. Staff can operate
the print queue for their assigned shop. Set the role in shop_users as needed.
Password reset remains a manual administrator workflow. Changing the stored
password invalidates existing cookies.

Optional email code sign-in requires a matching pre-enrolled Supabase Auth email
account for each shop user, a working mail sender, an email template containing
{{ .Token }}, SUPABASE_ANON_KEY and REQUIRE_EMAIL_OTP=true. Test enrollment before
enabling it. Only the email code field uses one-time-code autofill.

2. REQUIRED AUTOMATIC FILE REMOVAL

Enable Cron, pg_net and Vault in Supabase. Add Vault secrets pm_url (APP_ORIGIN)
and pm_cron (CRON_SECRET), then run schedule.sql once. Check that GET /api/cleanup
without authorization returns 401 and a scheduled request returns 200. Ensure
deployment protection allows the scheduled request on the production domain.

The job enqueues a request every minute even without visitors. It deletes up to
500 eligible objects per run through the Storage API in batches of 100. No
approval, order or payment is required. It includes abandoned uploads and all
pre-existing expired objects in prints. A failed batch remains eligible for retry.
Track failures in net._http_response and cron.job_run_details. Alert on old files
with this read-only check in the database:

 select count(*), min(created_at) from storage.objects
 where bucket_id='prints' and created_at <= now()-interval '16 minutes';

The app stops issuing downloads at 15 minutes from object creation. Signed
download URLs are limited to the remaining lifetime. Physical deletion normally
takes 15–16 minutes plus job duration. Backlogs, platform caching, outages and
existing signed URLs can affect that window. Delivery or cancellation attempts
earlier removal. Files already downloaded by a print shop are outside this job.
Supabase temporarily holds file bytes. Customer contact details, filenames,
order metadata and payment records persist. The cleanup is not a customer-data
purge. Use a dedicated bucket and test with a disposable upload before launch.

3. PAYMENT SETUP

Counter payment and direct shop UPI are available without Razorpay. UTR entry
is a claim only. Confirm receipt in the bank before manually marking paid.
For automatic direct UPI use a trusted server with a separate UPI_WEBHOOK_SECRET.
POST /api/webhooks/upi with shop (slug), orderNo, exact amount in rupees and
12-digit utr. Send x-webhook-signature as HMAC-SHA256 hex of the exact raw JSON
body. Amount-only matching is disabled. Update old integrations before launch.

Razorpay is opt-in for one merchant shop per deployment. Set RAZORPAY_SHOP_ID
to that shop's UUID, RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to test credentials,
and RAZORPAY_WEBHOOK_SECRET to a separate random value. Set automatic capture and
subscribe to payment.captured and order.paid at https://YOUR-DOMAIN/api/webhooks/razorpay.
Keep raw JSON intact through any proxy. Verify a test order, dismissal, retry,
failed payment, duplicate webhook and captured payment before using live keys.
Confirm payment and amount on both dashboards. Server verifies checkout HMAC
and fetches the payment, or validates the signed capture event. An authorization
alone is insufficient. No automated refunds, settlements to multiple shops or
chargeback processing. Reconcile late captures and abandoned gateway orders in
Razorpay before intervening. Never put payment secrets in public files.

4. PERFORMANCE AND OPERATIONS

Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN for shared rate limits
and 30-second QR caching. Use a dedicated Redis database. Without Redis, limits
fall back to local memory and QR generation runs uncached. Configure edge rate
limits for production. Only public settings use stale-while-revalidate. Private
order data is no-store. Dashboard totals use India time and lists use 25 rows.
API responses include X-Request-Id. JSON logs report method, route pattern,
status, ms, and rolling per-instance p95 over 256 requests. Aggregate ms by route
in the log service for fleet-wide percentiles. Alert on sustained p95 above
1500 ms, cleanup failures, 5xx and payment reconciliation failures. Redact
tracking keys, query strings, cookies and webhook payloads in hosting logs.

Vercel handles request distribution. The optional Dockerfile and ops/stack.yml
are an alternative for Docker Swarm. Build an immutable image, set PRINTMAN_IMAGE
to its registry digest, create untracked ops/production.env and deploy with
docker stack deploy -c ops/stack.yml printman. Use a trusted HTTPS reverse proxy
and upstream IP throttling. Swarm uses three replicas, ingress routing and
health-based rollback. The health check tests the process only. It does not
roll back SQL, Vercel releases or business errors. Use Vercel deployment rollback
separately. Cron and pg_net provide the cleanup queue.

5. GITHUB AND BACKUPS

Push to a private repository. Enable branch protection, required CI, secret
scanning, push protection and Dependabot alerts. Review service permissions.
The included checks run tests and npm audit. No repository settings were changed.
For daily encrypted application-table backups, configure a restricted GitHub
environment called production-backup with BACKUP_DATABASE_URL (read-only
Postgres connection with TLS) and BACKUP_AGE_RECIPIENT (age public key).
Keep the private age key offline. The scheduled workflow retains encrypted
archives for seven days. No Storage objects are included. Restrict artifact and
workflow access. Test a manual run and restore into a fresh staging database
with age -d and pg_restore, then reapply setup.sql for functions and triggers.
Review row counts and recreate Vault, Auth and scheduler settings separately.
Enable provider backups and point-in-time recovery as appropriate.

6. TEST RECORD AND LIMITS

npm ci --ignore-scripts
npm test

Seven local tests passed with simulated upstream HTTP and embedded
PostgreSQL. They cover protected routes, cleanup, order idempotency, totals,
payment replay, isolation, rollback and migration reruns. Local Node was 24.
CI targets Node 22. DOM smoke checks used simulated API responses and a CSS
stub. tests/ui.cjs is intended for jsdom 26.1.0 in CI. No real browser rendering,
live storage deletion, email delivery, gateway transaction, GitHub audit,
Redis performance, backup restore or production load test was performed.

Customer language controls cover core labels in English, Hindi and Gujarati.
Some secondary text and the admin portal remain English. Initial HTML contains
a static skeleton. Shop data loads dynamically. Back navigation uses browser
history and transitions where supported. Native predictive animation depends
on the device. Test mobile widths, reduced motion, uploads, PDFs, printers and
UPI app links on actual devices. PDF-lib is bundled locally. The PDF.js renderer loads from a CDN.
PDF and JPEG checks are format checks, not malware scanning. Use managed print
devices and add file scanning if required. This is not a security certification.
