SETUP
1. supabase.com: create a project (Mumbai region). Open SQL Editor, paste setup.sql, Run.
2. Put this folder on GitHub, then import it at vercel.com.
3. In Vercel > Settings > Environment Variables add:
   SUPABASE_URL          (Supabase project URL)
   SUPABASE_SERVICE_KEY  (secret / service_role key. Never share it or put it in public/)
   ADMIN_PASSWORD        (at least 10 characters; use a long random one)
4. Redeploy. Open https://YOUR-SITE/admin.html, set shop name, UPI ID and prices, print the QR.
PRINTING: use Chrome or Edge on the shop computer. Choose colour and sides in the print window.
Copies are already included, so leave copies = 1.
