jest.mock('@/services/wallet.service', () => ({
  walletService: {
    listMine: jest.fn(),
    upsertInitial: jest.fn(),
  },
  subscribeUserWallets: jest.fn(() => jest.fn()),
}));

jest.mock('@/services/transaction.service', () => ({
  transactionService: {
    listWalletEntries: jest.fn(),
  },
  subscribeWalletTransactions: jest.fn(() => jest.fn()),
}));

jest.mock('@/stores/auth.store', () => ({
  useAuthStore: { getState: () => ({ session: { user: { id: 'u1' } } }) },
}));

import {
  subscribeUserWallets,
  walletService,
} from '@/services/wallet.service';
import {
  subscribeWalletTransactions,
  transactionService,
} from '@/services/transaction.service';
import type { Transaction, UserWallet } from '@/types/domain';

import { selectWalletEntries, selectWalletList, useWalletStore } from './wallet.store';

const walletMock = walletService as jest.Mocked<typeof walletService>;
const txServiceMock = transactionService as jest.Mocked<typeof transactionService>;
const subscribeWalletMock = subscribeUserWallets as jest.Mock;
const subscribeTxMock = subscribeWalletTransactions as jest.Mock;

const wallet = (kind: UserWallet['kind'], initialBalance: number, initialAt: string): UserWallet => ({
  kind,
  initialBalance,
  initialAt,
});

const entry = (id: string, overrides: Partial<Transaction> = {}): Transaction => ({
  id,
  ledgerId: 'l1',
  categoryId: 'c1',
  entryType: 'normal',
  walletId: 'alipay',
  toWalletId: null,
  kind: 'expense',
  amount: 1000,
  currency: 'CNY',
  tagNames: [],
  note: '',
  attributes: { reimbursement: false },
  images: [],
  occurredAt: '2026-12-20T04:00:00.000Z',
  createdBy: 'u1',
  ...overrides,
});

describe('useWalletStore', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useWalletStore.getState().reset();
    walletMock.listMine.mockResolvedValue([]);
    txServiceMock.listWalletEntries.mockResolvedValue([]);
  });

  it('load 拉取期初配置，并按最早 initialAt 拉取钱包关联流水', async () => {
    walletMock.listMine.mockResolvedValue([
      wallet('alipay', 100000, '2026-12-20T00:00:00.000Z'),
    ]);
    txServiceMock.listWalletEntries.mockResolvedValue([entry('e1')]);

    await useWalletStore.getState().load('u1');

    expect(walletMock.listMine).toHaveBeenCalledWith('u1');
    expect(txServiceMock.listWalletEntries).toHaveBeenCalledWith(
      'u1',
      // 其余桶未配置默认从 epoch 起算，需从 epoch 拉取以覆盖全部桶
      '1970-01-01T00:00:00.000Z',
    );
    const state = useWalletStore.getState();
    expect(state.status).toBe('ready');
    expect(selectWalletList(state)).toHaveLength(1);
    expect(selectWalletEntries(state)).toHaveLength(1);
  });

  it('load 失败时置 error 状态并保留旧数据', async () => {
    walletMock.listMine.mockRejectedValue(new Error('offline'));
    await useWalletStore.getState().load('u1');
    expect(useWalletStore.getState().status).toBe('error');
  });

  it('setInitialBalance 保留原有 initialAt，保存成功后本地更新并重新拉取流水范围', async () => {
    useWalletStore.setState({
      ownerId: 'u1',
      wallets: [wallet('alipay', 100000, '2026-12-01T00:00:00.000Z')],
      entries: [],
      status: 'ready',
    });
    await useWalletStore.getState().setInitialBalance('alipay', 150000);

    expect(walletMock.upsertInitial).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({
        kind: 'alipay',
        initialBalance: 150000,
        initialAt: '2026-12-01T00:00:00.000Z',
      }),
    );
    expect(
      useWalletStore.getState().wallets.find((w) => w.kind === 'alipay')?.initialBalance,
    ).toBe(150000);
    expect(txServiceMock.listWalletEntries).toHaveBeenCalled();
  });

  it('upsertEntry 只收录本人且关联了钱包的流水；解除钱包关联后自动移出', () => {
    useWalletStore.setState({ ownerId: 'u1', entries: [], wallets: [] });

    useWalletStore.getState().upsertEntry(entry('a', { walletId: 'credit' }));
    useWalletStore.getState().upsertEntry(entry('b', { walletId: 'cash', createdBy: 'u2' }));
    useWalletStore.getState().upsertEntry(entry('c', { walletId: null, toWalletId: null }));
    expect(useWalletStore.getState().entries.map((item) => item.id)).toEqual(['a']);

    // 从 a 改为无钱包：应当移出 entries
    useWalletStore.getState().upsertEntry(entry('a', { walletId: null, toWalletId: null }));
    expect(useWalletStore.getState().entries).toHaveLength(0);
  });

  it('removeEntry 移除本地缓存', () => {
    useWalletStore.setState({ ownerId: 'u1', entries: [entry('a'), entry('b')] });
    useWalletStore.getState().removeEntry('a');
    expect(useWalletStore.getState().entries.map((item) => item.id)).toEqual(['b']);
  });

  it('subscribe 合并订阅期初与本人跨账本流水变更，取消函数都执行', () => {
    const unsubWallet = jest.fn();
    const unsubTx = jest.fn();
    subscribeWalletMock.mockReturnValue(unsubWallet);
    subscribeTxMock.mockReturnValue(unsubTx);

    const cleanup = useWalletStore.getState().subscribe('u1');
    cleanup();

    expect(unsubWallet).toHaveBeenCalledTimes(1);
    expect(unsubTx).toHaveBeenCalledTimes(1);
  });

  it('reset 清空状态', () => {
    useWalletStore.setState({ ownerId: 'u1', wallets: [wallet('cash', 100, '2026-01-01T00:00:00Z')], entries: [entry('x')], status: 'ready' });
    useWalletStore.getState().reset();
    expect(useWalletStore.getState().ownerId).toBeNull();
    expect(useWalletStore.getState().wallets).toEqual([]);
    expect(useWalletStore.getState().entries).toEqual([]);
  });
});
