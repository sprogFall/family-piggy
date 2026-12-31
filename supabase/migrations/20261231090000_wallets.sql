-- 个人固定 5 钱包桶（支付宝 / 微信 / 信用卡 / 储蓄卡 / 现金）：
-- 1) 桶固定归属于个人（owner_id），不随账本隔离；RLS 保证只有本人可读写余额配置与期初设置；
-- 2) 流水通过 wallet_id（关联桶）与 to_wallet_id（转入桶）关联固定桶编码，entry_type 区分普通收支 / 转账 / 余额校准；
-- 3) 桶当前余额 = 期初余额 + 期初时间点之后本人流水产生的净变动，不单独落库「当前余额」以免改删单后漂移。

create table if not exists public.user_wallets (
  owner_id        uuid        not null references auth.users (id) on delete cascade,
  kind            text        not null check (kind in ('alipay', 'wechat', 'credit', 'debit', 'cash')),
  initial_balance bigint      not null default 0, -- 期初余额（分）；信用卡欠款以负数表示
  initial_at      timestamptz not null default now(), -- 期初时间点：只统计不早于该时间的钱包流水
  updated_at      timestamptz not null default now(),
  primary key (owner_id, kind)
);

comment on table public.user_wallets is '个人钱包桶期初配置（固定 5 桶；无记录时默认期初余额 0、期初时间不限）';
comment on column public.user_wallets.owner_id is '钱包主人用户 ID（仅本人可见可写，家庭账本也不共享）';
comment on column public.user_wallets.kind is '固定钱包桶：alipay=支付宝、wechat=微信、credit=信用卡、debit=储蓄卡、cash=现金';
comment on column public.user_wallets.initial_balance is '期初余额（分，整数）；信用卡当前欠款以负数存储';
comment on column public.user_wallets.initial_at is '期初时间点（ISO 时间）；只累计该时间起且关联本桶的本人 CNY 流水';
comment on column public.user_wallets.updated_at is '最后更新时间';

alter table public.user_wallets enable row level security;

drop policy if exists user_wallets_select on public.user_wallets;
create policy user_wallets_select on public.user_wallets for select
  using (owner_id = auth.uid());

drop policy if exists user_wallets_insert on public.user_wallets;
create policy user_wallets_insert on public.user_wallets for insert
  with check (owner_id = auth.uid());

drop policy if exists user_wallets_update on public.user_wallets;
create policy user_wallets_update on public.user_wallets for update
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists user_wallets_delete on public.user_wallets;
create policy user_wallets_delete on public.user_wallets for delete
  using (owner_id = auth.uid());

drop trigger if exists trg_touch_user_wallets on public.user_wallets;
create trigger trg_touch_user_wallets
  before update on public.user_wallets
  for each row execute function public.touch_updated_at();

-- 流水钱包字段：category_id 对转账/校准允许为空，其余类型仍由约束与业务校验保证有分类
alter table public.transactions alter column category_id drop not null;

alter table public.transactions
  add column if not exists entry_type text not null default 'normal';
alter table public.transactions
  add column if not exists wallet_id text;
alter table public.transactions
  add column if not exists to_wallet_id text;

comment on column public.transactions.entry_type is '流水形态：normal=普通收支（计收支统计），transfer=钱包转账（不计收支），adjustment=余额校准（不计收支）';
comment on column public.transactions.wallet_id is '关联的钱包桶：普通收支/校准为扣款桶，转账为转出桶；NULL 表示未关联钱包';
comment on column public.transactions.to_wallet_id is '转入钱包桶：仅 entry_type=transfer 时非空';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'transactions_entry_type_check') then
    alter table public.transactions
      add constraint transactions_entry_type_check check (entry_type in ('normal', 'transfer', 'adjustment'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'transactions_wallet_id_check') then
    alter table public.transactions
      add constraint transactions_wallet_id_check check (wallet_id is null or wallet_id in ('alipay', 'wechat', 'credit', 'debit', 'cash'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'transactions_to_wallet_id_check') then
    alter table public.transactions
      add constraint transactions_to_wallet_id_check check (to_wallet_id is null or to_wallet_id in ('alipay', 'wechat', 'credit', 'debit', 'cash'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'transactions_entry_shape_check') then
    alter table public.transactions
      add constraint transactions_entry_shape_check check (
        (entry_type = 'normal' and category_id is not null and to_wallet_id is null)
        or (entry_type = 'transfer' and category_id is null and wallet_id is not null and to_wallet_id is not null and wallet_id <> to_wallet_id)
        or (entry_type = 'adjustment' and category_id is null and wallet_id is not null and to_wallet_id is null)
      );
  end if;
end $$;

create index if not exists idx_transactions_creator_wallet
  on public.transactions (created_by, wallet_id) where wallet_id is not null;
create index if not exists idx_transactions_creator_to_wallet
  on public.transactions (created_by, to_wallet_id) where to_wallet_id is not null;

-- 期初配置加入 Realtime：多设备改期初余额实时同步
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'user_wallets'
  ) then
    alter publication supabase_realtime add table public.user_wallets;
  end if;
end $$;
