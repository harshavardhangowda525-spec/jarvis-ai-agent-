begin;
create table organizations(id uuid primary key default gen_random_uuid(),name text not null,created_at timestamptz default now());
insert into organizations(name) values ('Infinity Web & Apps');
create table profiles(id uuid primary key,org uuid not null references organizations,role text not null check(role in ('owner','editor','viewer')),created_at timestamptz default now());
create table pipeline_stages(id int primary key,name text unique not null,probability int check(probability between 0 and 100));
insert into pipeline_stages values (0,'New Lead',5),(1,'Contact Attempted',10),(2,'Not Reachable',3),(3,'Follow-up Required',20),(4,'Interested',40),(5,'Highly Interested',60),(6,'Meeting Scheduled',65),(7,'Demo Completed',70),(8,'Quotation Sent',75),(9,'Negotiation',85),(10,'Converted',100),(11,'Not Interested',0),(12,'Lost',0);
create table leads(id uuid primary key default gen_random_uuid(),org uuid not null references organizations,name text not null check(length(trim(name))>0),stage int not null references pipeline_stages default 0,value numeric(14,2) not null default 0 check(value>=0),info jsonb not null default '{}',created_at timestamptz not null default now(),updated_at timestamptz not null default now(),unique(org,id));
create unique index lead_name on leads(org,lower(trim(name)),lower(coalesce(info->>'address','')));
create unique index lead_email on leads(org,lower(nullif(info->>'email','')));
create unique index lead_phone on leads(org,nullif(info->>'normalized',''));
create index funnel on leads(org,stage);
do $$
declare t text;
begin
foreach t in array array['clients','contacts','services','lead_status_history','followups','meetings','activities','quotations','projects','payments','notifications','push_subscriptions','csv_imports','custom_fields','integrations','api_tokens','webhook_events','audit_logs','user_settings','documents'] loop
execute format('create table %I(id uuid primary key default gen_random_uuid(),org uuid not null references organizations,lead uuid,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),info jsonb not null default ''{}'',foreign key(org,lead) references leads(org,id) on delete cascade)',t);
execute format('create index on %I(org,lead,created_at desc)',t);
end loop; end $$;
alter table clients alter lead set not null,add unique(org,lead);
alter table projects add foreign key(org,lead) references clients(org,lead) on delete cascade, add unique(org,lead);
alter table payments add foreign key(org,lead) references clients(org,lead) on delete cascade,alter lead set not null,add amount numeric(14,2) not null check(amount>0);
alter table followups alter lead set not null, add due timestamptz not null,add completed timestamptz;
create index pending on followups(org,due) where completed is null;
alter table meetings add due timestamptz not null;
alter table documents add body bytea not null;
alter table api_tokens add digest text unique not null,add revoked timestamptz;
alter table user_settings add unique(org);
alter table integrations add unique(org);
alter table push_subscriptions add endpoint text unique not null,add subscriber uuid not null;
alter table notifications add dedup text unique not null;
alter table webhook_events add dedup text unique not null;
alter table audit_logs drop constraint audit_logs_org_lead_fkey;
create table limits(bucket text primary key, hits int not null,expires timestamptz not null);
do $$ declare t text;
begin
foreach t in array array['organizations','profiles','pipeline_stages','leads','clients','contacts','services','lead_status_history','followups','meetings','activities','quotations','projects','payments','notifications','push_subscriptions','csv_imports','custom_fields','integrations','api_tokens','webhook_events','audit_logs','user_settings','documents','limits'] loop
execute format('alter table %I enable row level security',t);
execute format('revoke all on %I from public,anon,authenticated',t);
end loop;end $$;
grant select on profiles,audit_logs to authenticated;
create policy self on profiles for select to authenticated using(id=(select auth.uid()));
create policy updates on audit_logs for select to authenticated using(org in (select org from profiles where id=(select auth.uid())));
commit;
