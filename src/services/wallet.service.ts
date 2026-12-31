import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';

import { supabase } from '@/lib/supabase';
import type { UserWallet } from '@/types/domain';
import { toUserWallet, type UserWalletRow } from '@/types/db';
import type { WalletKind } from '@/domain/wallet';

export interface InitialWalletInput {
  kind: WalletKind;
  initialBalance: number;
  initialAt: string;
}

export const walletService = {
  async listMine(userId: string): Promise<UserWallet[]> {
    const { data, error } = await supabase
      .from('user_wallets')
      .select('*')
      .eq('owner_id', userId);
    if (error) throw new Error('钱包配置加载失败');
    return (data as UserWalletRow[])
      .map(toUserWallet)
      .filter((item): item is UserWallet => item !== null);
  },

  async upsertInitial(userId: string, input: InitialWalletInput): Promise<void> {
    const { error } = await supabase.from('user_wallets').upsert(
      {
        owner_id: userId,
        kind: input.kind,
        initial_balance: input.initialBalance,
        initial_at: input.initialAt,
      },
      { onConflict: 'owner_id,kind' },
    );
    if (error) throw new Error('期初余额保存失败');
  },
};

export interface WalletRealtimeHandlers {
  onUpsert?: (wallet: UserWallet) => void;
}

let walletSubscriptionSeq = 0;

/** 订阅本人期初配置变更（多设备同步）；topic 带递增序号避免复用未移除的旧通道 */
export const subscribeUserWallets = (
  userId: string,
  handlers: WalletRealtimeHandlers,
): (() => void) => {
  walletSubscriptionSeq += 1;
  const channel = supabase.channel(`user-wallets-${userId}-${walletSubscriptionSeq}`);

  channel.on(
    'postgres_changes' as never,
    {
      event: '*',
      schema: 'public',
      table: 'user_wallets',
      filter: `owner_id=eq.${userId}`,
    },
    (payload: RealtimePostgresChangesPayload<UserWalletRow>) => {
      if ((payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') && payload.new) {
        const wallet = toUserWallet(payload.new as UserWalletRow);
        if (wallet) handlers.onUpsert?.(wallet);
      }
    },
  );
  channel.subscribe();

  return () => {
    void supabase.removeChannel(channel).catch(() => undefined);
  };
};
