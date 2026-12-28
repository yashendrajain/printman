-- Enable Supabase Cron, pg_net and Vault. Add pm_url (HTTPS origin, no trailing slash)
-- and pm_cron (same as CRON_SECRET) using the dashboard Vault form first.
do $$ begin
 if (select count(*) from vault.decrypted_secrets where name in ('pm_url','pm_cron'))<>2 then
 raise exception 'Configure pm_url and pm_cron in Vault first'; end if;
end $$;
select cron.schedule('printman-cleanup','* * * * *',$job$
 select net.http_get(
 url:=(select decrypted_secret from vault.decrypted_secrets where name='pm_url')||'/api/cleanup',
 headers:=jsonb_build_object('Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='pm_cron')),
 timeout_milliseconds:=25000);
$job$);

-- Run every minute. Login and device checks enforce the cutoff even between runs.
select cron.schedule('printman-trial-expiry','* * * * *',$job$
 select public.pm_expire_trials();
$job$);
select cron.schedule('printman-order-mail','* * * * *',$job$
 select net.http_post(
 url:=(select decrypted_secret from vault.decrypted_secrets where name='pm_url')||'/api/order-mail',
 headers:=jsonb_build_object('Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='pm_cron'),'Content-Type','application/json'),
 body:='{}'::jsonb,timeout_milliseconds:=58000)
 where exists(select 1 from public.pm_mail m join public.orders o on o.no=m.order_no where m.sent_at is null and attempts<5 and retry_at<=now() and o.files_until>now());
$job$);
