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
