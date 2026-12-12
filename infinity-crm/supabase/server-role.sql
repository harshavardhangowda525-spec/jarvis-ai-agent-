-- Fresh isolated project only. Set a random password separately with \password infinity_server.
create role infinity_server login noinherit;
grant usage on schema public to infinity_server;
do $$ declare t text;
begin
foreach t in array array['organizations','profiles','pipeline_stages','leads','clients','contacts','services','lead_status_history','followups','meetings','activities','quotations','projects','payments','notifications','push_subscriptions','csv_imports','custom_fields','integrations','api_tokens','webhook_events','audit_logs','user_settings','documents','limits'] loop
 execute format('grant select on public.%I to infinity_server',t);
 execute format('create policy server_access on public.%I to infinity_server using (true) with check (true)',t);
 if t not in ('organizations','profiles','pipeline_stages','audit_logs') then
 execute format('grant insert,update,delete on public.%I to infinity_server',t);
 end if;
end loop;end $$;
grant insert on public.audit_logs to infinity_server;
grant update(name) on public.organizations to infinity_server;
