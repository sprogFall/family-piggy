import { create } from 'zustand';

import { earliestInitialAt, type WalletKind } from '@/domain/wallet';
import { transactionService, subscribeWalletTransactions } from '@/services/transaction.service';
import { subscribeUserWallets, walletService } from '@/services/wallet.service';
import { useAuthStore } from '@/stores/auth.store';
import type { Transaction, UserWallet } from '@/types/domain';

type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

interface WalletState {
  ownerId: string | null;
  /** 本人已配置的期初行（未配置桶视为期初余额 0） */
  wallets: UserWallet[];
  /** 本人关联了钱包桶的流水（跨个人与家庭账本），余额由 domain 实时推导 */
  entries: Transaction[];
  status: LoadStatus;
  load: (userId: string) => Promise<void>;
  refreshEntries: () => Promise<void>;
  setInitialBalance: (kind: WalletKind, initialBalance: number) => Promise<void>;
  upsertEntry: (tx: Transaction) => void;
  removeEntry: (id: string) => void;
  upsertWalletLocal: (wallet: UserWallet) => void;
  subscribe: (userId: string) => () => void;
  reset: () => void;
}

export const useWalletStore = create<WalletState>((set, get) => ({
  ownerId: null,
  wallets: [],
  entries: [],
  status: 'idle',

  load: async (userId) => {
    const switching = get().ownerId !== userId;
    set({
      ownerId: userId,
      status: 'loading',
      ...(switching ? { wallets: [], entries: [] } : {}),
    });
    try {
      const wallets = await walletService.listMine(userId);
      const entries = await transactionService.listWalletEntries(userId, earliestInitialAt(wallets));
      if (get().ownerId !== userId) return;
      set({ wallets, entries, status: 'ready' });
    } catch {
      if (get().ownerId !== userId) return;
      set({ status: 'error' });
    }
  },

  refreshEntries: async () => {
    const { ownerId, wallets } = get();
    if (!ownerId) return;
    try {
      const entries = await transactionService.listWalletEntries(
        ownerId,
        earliestInitialAt(wallets),
      );
      if (get().ownerId !== ownerId) return;
      set({ entries });
    } catch {
      // 刷新失败保留本地已算出的流水，避免短暂网络抖动清空余额
    }
  },

  setInitialBalance: async (kind, initialBalance) => {
    const userId = useAuthStore.getState().session?.user.id;
    if (!userId) throw new Error('未登录');
    const existing = get().wallets.find((wallet) => wallet.kind === kind);
    // 改期初金额不动期初时间点，避免原先已生效的时间窗口内流水被悄悄排除或重复计入
    const initialAt = existing?.initialAt ?? new Date().toISOString();
    await walletService.upsertInitial(userId, { kind, initialBalance, initialAt });
    const next = get().wallets.filter((wallet) => wallet.kind !== kind);
    set({ wallets: [...next, { kind, initialBalance, initialAt }] });
    await get().refreshEntries();
  },

  upsertEntry: (tx) => {
    const { ownerId, entries } = get();
    if (ownerId !== null && tx.createdBy !== ownerId) return;
    const without = entries.filter((item) => item.id !== tx.id);
    const linked = tx.walletId !== null || tx.toWalletId !== null;
    set({ entries: linked ? [tx, ...without] : without });
  },

  removeEntry: (id) => {
    set({ entries: get().entries.filter((item) => item.id !== id) });
  },

  upsertWalletLocal: (wallet) => {
    const next = get().wallets.filter((item) => item.kind !== wallet.kind);
    set({ wallets: [...next, wallet] });
  },

  subscribe: (userId) => {
    const unsubWallets = subscribeUserWallets(userId, {
      onUpsert: (wallet) => {
        get().upsertWalletLocal(wallet);
        void get().refreshEntries();
      },
    });
    const unsubTransactions = subscribeWalletTransactions(userId, {
      onUpsert: (tx) => get().upsertEntry(tx),
      onDelete: (id) => get().removeEntry(id),
    });
    return () => {
      unsubWallets();
      unsubTransactions();
    };
  },

  reset: () => {
    set({ ownerId: null, wallets: [], entries: [], status: 'idle' });
  },
}));

export const selectWalletList = (state: WalletState): UserWallet[] => state.wallets;

export const selectWalletEntries = (state: WalletState): Transaction[] => state.entries;
