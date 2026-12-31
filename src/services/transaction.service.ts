import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';

import { supabase } from '@/lib/supabase';
import type { CreateTransactionInput, Transaction, UpdateTransactionInput } from '@/types/domain';
import { toTransaction, type TransactionRow } from '@/types/db';

export const transactionService = {
  /** 拉取某账本 [start, end) 区间流水，时间倒序 */
  async listMonth(ledgerId: string, start: string, end: string): Promise<Transaction[]> {
    const { data, error } = await supabase
      .from('transactions')
      .select('*')
      .eq('ledger_id', ledgerId)
      .gte('occurred_at', start)
      .lt('occurred_at', end)
      .order('occurred_at', { ascending: false });
    if (error) throw new Error('加载账单失败');
    return (data as TransactionRow[]).map(toTransaction);
  },

  /** 按 ID 回源查询单条流水（跨账本打开钱包明细等本地缓存未命中场景） */
  async getById(id: string): Promise<Transaction | null> {
    const { data, error } = await supabase
      .from('transactions')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw new Error('账单加载失败');
    return data ? toTransaction(data as TransactionRow) : null;
  },

  /** 拉取本人自 sinceISO 起关联了钱包桶的全部流水（跨个人与家庭账本） */
  async listWalletEntries(userId: string, sinceISO: string): Promise<Transaction[]> {
    const { data, error } = await supabase
      .from('transactions')
      .select('*')
      .eq('created_by', userId)
      .or('wallet_id.not.is.null,to_wallet_id.not.is.null')
      .gte('occurred_at', sinceISO)
      .order('occurred_at', { ascending: false });
    if (error) throw new Error('钱包流水加载失败');
    return (data as TransactionRow[]).map(toTransaction);
  },

  async create(input: CreateTransactionInput, createdBy: string): Promise<Transaction> {
    const { data, error } = await supabase
      .from('transactions')
      .insert({
        ledger_id: input.ledgerId,
        category_id: input.categoryId,
        entry_type: input.entryType ?? 'normal',
        wallet_id: input.walletId ?? null,
        to_wallet_id: input.toWalletId ?? null,
        kind: input.kind,
        amount: input.amount,
        currency: input.currency,
        tag_names: input.tagNames,
        note: input.note,
        attributes: input.attributes,
        images: input.images,
        occurred_at: input.occurredAt,
        created_by: createdBy,
      })
      .select('*')
      .single();
    if (error) throw new Error('记一笔失败');
    return toTransaction(data as TransactionRow);
  },

  async createMany(
    inputs: (CreateTransactionInput & { createdBy: string })[],
  ): Promise<void> {
    const rows = inputs.map((input) => ({
      ledger_id: input.ledgerId,
      category_id: input.categoryId,
      entry_type: input.entryType ?? 'normal',
      wallet_id: input.walletId ?? null,
      to_wallet_id: input.toWalletId ?? null,
      kind: input.kind,
      amount: input.amount,
      currency: input.currency,
      tag_names: input.tagNames,
      note: input.note,
      attributes: input.attributes,
      images: input.images,
      occurred_at: input.occurredAt,
      created_by: input.createdBy,
    }));
    const { error } = await supabase.from('transactions').insert(rows);
    if (error) throw new Error('批量导入失败');
  },

  async update(id: string, patch: UpdateTransactionInput): Promise<void> {
    const row: Record<string, unknown> = {};
    if (patch.categoryId !== undefined) row.category_id = patch.categoryId;
    if (patch.entryType !== undefined) row.entry_type = patch.entryType;
    if (patch.walletId !== undefined) row.wallet_id = patch.walletId;
    if (patch.toWalletId !== undefined) row.to_wallet_id = patch.toWalletId;
    if (patch.kind !== undefined) row.kind = patch.kind;
    if (patch.amount !== undefined) row.amount = patch.amount;
    if (patch.currency !== undefined) row.currency = patch.currency;
    if (patch.tagNames !== undefined) row.tag_names = patch.tagNames;
    if (patch.note !== undefined) row.note = patch.note;
    if (patch.attributes !== undefined) row.attributes = patch.attributes;
    if (patch.images !== undefined) row.images = patch.images;
    if (patch.occurredAt !== undefined) row.occurred_at = patch.occurredAt;
    const { error } = await supabase.from('transactions').update(row).eq('id', id);
    if (error) throw new Error('修改账单失败');
  },

  async remove(id: string): Promise<void> {
    const { error } = await supabase.from('transactions').delete().eq('id', id);
    if (error) throw new Error('删除账单失败');
  },
};

export interface RealtimeHandlers {
  onUpsert?: (tx: Transaction) => void;
  onDelete?: (id: string) => void;
}

/**
 * 订阅序号：保证每次订阅使用唯一 topic。
 *
 * supabase-js 的 `client.channel(topic)` 会按 topic 复用已存在的 channel，而
 * `removeChannel` 是异步的（需等待服务端回包才从 channels 中移除）。若沿用固定的
 * `transactions-${ledgerId}`，在首页与账单页之间切换时，新订阅会命中上一个尚未移除、
 * 仍处于 joined/joining 的 channel，此时 `channel.on(...)` 会同步抛
 * "cannot add callbacks after subscribe()"，在 useFocusEffect 中直接导致 App 闪退。
 */
let subscriptionSeq = 0;

/** 订阅账本流水实时变更，返回取消订阅函数 */
export const subscribeTransactions = (
  ledgerId: string,
  handlers: RealtimeHandlers,
): (() => void) => {
  subscriptionSeq += 1;
  const channel = supabase.channel(`transactions-${ledgerId}-${subscriptionSeq}`);

  channel.on(
    'postgres_changes' as never,
    {
      event: '*',
      schema: 'public',
      table: 'transactions',
      filter: `ledger_id=eq.${ledgerId}`,
    },
    (payload: RealtimePostgresChangesPayload<TransactionRow>) => {
      if ((payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') && payload.new) {
        handlers.onUpsert?.(toTransaction(payload.new as TransactionRow));
      }
      if (payload.eventType === 'DELETE' && payload.old) {
        const old = payload.old as { id?: string };
        if (old.id) handlers.onDelete?.(old.id);
      }
    },
  );
  channel.subscribe();

  return () => {
    void supabase.removeChannel(channel).catch(() => undefined);
  };
};

/** 订阅本人全部流水变更（跨账本）：供个人钱包余额实时更新关联记录 */
export const subscribeWalletTransactions = (
  userId: string,
  handlers: RealtimeHandlers,
): (() => void) => {
  subscriptionSeq += 1;
  const channel = supabase.channel(`wallet-transactions-${userId}-${subscriptionSeq}`);

  channel.on(
    'postgres_changes' as never,
    {
      event: '*',
      schema: 'public',
      table: 'transactions',
      filter: `created_by=eq.${userId}`,
    },
    (payload: RealtimePostgresChangesPayload<TransactionRow>) => {
      if ((payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') && payload.new) {
        handlers.onUpsert?.(toTransaction(payload.new as TransactionRow));
      }
      if (payload.eventType === 'DELETE' && payload.old) {
        const old = payload.old as { id?: string };
        if (old.id) handlers.onDelete?.(old.id);
      }
    },
  );
  channel.subscribe();

  return () => {
    void supabase.removeChannel(channel).catch(() => undefined);
  };
};
