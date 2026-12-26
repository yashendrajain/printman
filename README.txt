SETUP
1. supabase.com: create a project (Mumbai region). Open SQL Editor, paste setup.sql, Run.
2. Put this folder on GitHub, then import it at vercel.com.
3. In Vercel > Settings > Environment Variables add:
   SUPABASE_URL          (Supabase project URL)
   SUPABASE_SERVICE_KEY  (secret / service_role key. Never share it or put it in public/)
   ADMIN_PASSWORD        (at least 10 characters; use a long random one)
4. Redeploy. Open https://YOUR-SITE/admin.html, set shop name, UPI ID and prices, print the QR.
AUTO-DELETE: Uploaded files are automatically deleted from Supabase Storage after 15 minutes
(on every API check/download and when an order is marked Delivered or Cancelled).
Optional: ping https://YOUR-SITE/api/cleanup every 5 minutes using a free cron service
(e.g. cron-job.org) to wipe idle files even when no one is visiting the site.
PRINTING: use Chrome or Edge on the shop computer. Choose colour and sides in the print window.
Copies are already included, so leave copies = 1.
