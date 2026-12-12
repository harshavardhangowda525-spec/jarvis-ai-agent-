-- Install pg_cron and pg_net in the project first. Create the two Vault entries in the dashboard.
select cron.schedule('infinity-dispatch','* * * * *',$job$
select net.http_post(
 url:=(select decrypted_secret from vault.decrypted_secrets where name='infinity_worker_url'),
 headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='infinity_cron_secret')),
 body:='{}'::jsonb,timeout_milliseconds:=45000
);
$job$);
