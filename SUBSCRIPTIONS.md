# Printman | Plans and order alerts

## Before going live

1. Back up the database. Use a separate Supabase project and Vercel preview for testing. Keep the original settings described in README.txt. Run setup.sql in the Supabase SQL Editor before switching the app. Existing shops keep access. Review which shops already exist before the migration.
2. Enable email signups and email confirmation in Supabase Auth. Configure a working custom SMTP sender for shop email addresses. In both Confirm signup and Magic Link email templates include the code field `{{ .Token }}`. Set SUPABASE_ANON_KEY in Vercel. Signup and changes to the order notification address require a code. Optional REQUIRE_EMAIL_OTP for every sign-in is separate.
3. Verify a domain in Resend. Set RESEND_API_KEY and PRINTMAN_FROM (an address on that domain) on the server. APP_ORIGIN must be your exact HTTPS address without a trailing slash. Never put secrets in public files or send them by WhatsApp.
4. Deploy the project root including public/downloads. Enable Supabase Cron, pg_net and Vault. Set Vault pm_url to APP_ORIGIN and pm_cron to the same random secret as CRON_SECRET (32 or more characters). Run schedule.sql even if an older cleanup schedule exists. Allow the two scheduled endpoints through hosting protection while keeping their bearer checks.
5. Check the three jobs in Supabase Cron. Verify a real test inbox receives the OTP, then place a test online order and check the alert. Test with a harmless page. Check both buttons at /downloads.html. The bundled Connect builds are unsigned pilots. Sign the Windows app and sign and notarize the Mac app before broad distribution. Replace the two public files with the same filenames. See CONNECT.md for setup.

## Trial access

New shops start a fixed-date trial. The plan picker opens after verified signup. A second reminder appears five minutes after first sign-in, waiting for an active tab and any open dialog to close. The server blocks trial access and new trial signup at midnight starting 31 December 2026 in India. This date applies to everyone, including late signups.

The next successful minute job removes all unpaid trial owner and staff credentials from shop_users, disconnects Connect and disables those shops. This is irreversible without a backup. Existing shops and paid plans are excluded. Shop records, sales, customer records and separate Supabase Auth identities used for OTP remain. Supabase OTP alone cannot sign in to the Printman dashboard. Uploaded print files follow their separate cleanup schedule.

## Activate a verified purchase

1. The buyer chooses 1 year for ₹2,500, 2 years for ₹4,500 or 3 years for ₹6,000. WhatsApp opens a draft. The buyer taps Send. The number is omitted from the Printman screen but visible in the redirect and potentially in WhatsApp.
2. Verify the payment in your merchant account. Match the buyer to the shop ID in Settings. Activate before trial cleanup. After the deadline, create a fresh shop via the protected provisioning endpoint in README.txt for new buyers. It stays pending until activated. A deleted login cannot be renewed.
3. In the Supabase SQL Editor, run the lookup. Confirm the correct owner, then replace both placeholders in the activation query and choose 1, 2 or 3. Use a unique verified transaction reference. Never paste a buyer's untrusted text as SQL.

```sql
select s.id, s.slug, u.email, s.plan_kind, s.plan_until
from public.shops s join public.shop_users u on u.shop_id=s.id
where u.role='owner' order by s.created_at desc;
```

```sql
select public.pm_activate('SHOP-UUID'::uuid, 3, 'VERIFIED-PAYMENT-REFERENCE');
```

An identical reference and term returns the original expiry. A new verified purchase extends an active paid plan from its expiry, or starts today if inactive. Expired paid accounts retain credentials for renewal. The app does not bill automatically.

## Order alerts

New registrations subscribe their verified email. Existing owners can verify an inbox or turn alerts off in Settings → New order emails. One verified owner receives the customer name, amount, order number and dashboard link. Do not interpret this as payment confirmation. No documents or print links are sent. Customer names may persist in email independently of upload deletion.

Supabase queues online orders at insertion. The scheduler calls the server every minute, with up to ten jobs per run. Resend delivers the messages. Provider acceptance does not guarantee inbox placement. The worker retries up to five times while files remain valid and the order remains open. Manual sales are excluded. Check pm_mail attempts, last_error and sent_at, Cron history and the provider dashboard if an email is missing. Monitor backlog if volume approaches ten online orders per minute.
