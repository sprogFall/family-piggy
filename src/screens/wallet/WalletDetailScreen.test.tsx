jest.mock('@react-navigation/native', () => ({
  useFocusEffect: jest.fn(),
}));

jest.mock('@/services/transaction.service', () => ({
  transactionService: {
    create: jest.fn(),
    remove: jest.fn(),
    listMonth: jest.fn(async () => []),
    listWalletEntries: jest.fn(async () => []),
    update: jest.fn(),
  },
  subscribeTransactions: jest.fn(() => jest.fn()),
  subscribeWalletTransactions: jest.fn(() => jest.fn()),
}));

jest.mock('@/services/wallet.service', () => ({
  walletService: {
    listMine: jest.fn(async () => []),
    upsertInitial: jest.fn(async () => undefined),
  },
  subscribeUserWallets: jest.fn(() => jest.fn()),
}));

import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { transactionService } from '@/services/transaction.service';
import { walletService } from '@/services/wallet.service';
import { useAuthStore } from '@/stores/auth.store';
import { useLedgerStore } from '@/stores/ledger.store';
import { useToastStore } from '@/stores/toast.store';
import { useTransactionStore } from '@/stores/transaction.store';
import { useWalletStore } from '@/stores/wallet.store';
import type { Transaction } from '@/types/domain';

import { WalletDetailScreen } from './WalletDetailScreen';

const METRICS = {
  frame: { height: 844, width: 390, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 47 },
};

const tx = (id: string, overrides: Partial<Transaction>): Transaction => ({
  id,
  ledgerId: 'l1',
  categoryId: null,
  entryType: 'normal',
  walletId: null,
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

const navigation = {
  navigate: jest.fn(),
  goBack: jest.fn(),
  setParams: jest.fn(),
};

const renderDetail = (kind: 'credit' | 'alipay' = 'credit') =>
  render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <WalletDetailScreen navigation={navigation as never} route={{ params: { kind } } as never} />
    </SafeAreaProvider>,
  );

const createMock = transactionService.create as jest.Mock;

describe('WalletDetailScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useAuthStore.setState({
      status: 'signedIn',
      session: { user: { id: 'u1' } } as never,
      profile: null,
    });
    useLedgerStore.setState({
      activeLedgerId: 'l1',
      ledgers: [
        {
          id: 'l1',
          name: '个人账本',
          type: 'personal',
          ownerId: 'u1',
          familyId: null,
          monthlyBudget: 0,
          createdAt: '2024-01-01T00:00:00.000Z',
        },
      ],
    });
    useTransactionStore.setState({ buckets: {}, periodBuckets: {} });
    useWalletStore.getState().reset();
    // 信用卡：期初欠款 3000，刷卡消费 200，储蓄卡还款转入 3000 -> 当前欠 200
    useWalletStore.setState({
      ownerId: 'u1',
      wallets: [
        { kind: 'credit', initialBalance: -300000, initialAt: '2026-12-01T00:00:00.000Z' },
      ],
      entries: [
        tx('spend', { walletId: 'credit', categoryId: 'c1', amount: 20000 }),
        tx('repay', {
          walletId: 'debit',
          toWalletId: 'credit',
          entryType: 'transfer',
          amount: 300000,
        }),
      ],
      status: 'ready',
    });
  });

  afterEach(() => {
    useToastStore.getState().hide();
  });

  it('信用卡直接以负数显示当前余额（欠款为负），明细不重复计成支出', () => {
    renderDetail('credit');
    expect(screen.getByText('当前余额（负数即欠款）')).toBeTruthy();
    expect(screen.getByText('-¥200.00')).toBeTruthy();
    expect(screen.getByText('关联流水（2）')).toBeTruthy();
    expect(screen.getByText('储蓄卡 → 信用卡')).toBeTruthy();
    expect(screen.queryByText('余额调整')).toBeNull();
  });

  it('点还款跳转预填好的转账参数（金额带出当前欠款）', () => {
    renderDetail('credit');
    fireEvent.press(screen.getByText('还款'));
    expect(navigation.navigate).toHaveBeenCalledWith('AddTransaction', {
      initialTab: 'transfer',
      fromWallet: expect.any(String),
      toWallet: 'credit',
      initialAmount: '200.00',
    });
    const params = navigation.navigate.mock.calls[0][1];
    expect(params.fromWallet).not.toBe('credit');
  });

  it('校准信用卡欠款：差额生成 adjustment 调整流水并立即刷新余额', async () => {
    createMock.mockImplementation(async (input) => ({
      ...tx('adj', {}),
      ...input,
      id: 'adj',
      entryType: input.entryType ?? 'normal',
      walletId: input.walletId ?? null,
      toWalletId: input.toWalletId ?? null,
    }));
    renderDetail('credit');

    fireEvent.press(screen.getByText('校准'));
    // 预填值是 -200（4 字符），退格清空后用计算器键盘输入 -150（负数即欠款）
    for (let i = 0; i < 4; i++) fireEvent.press(screen.getByLabelText('backspace'));
    fireEvent.press(screen.getByLabelText('operator--'));
    fireEvent.press(screen.getByLabelText('1'));
    fireEvent.press(screen.getByLabelText('5'));
    fireEvent.press(screen.getByLabelText('0'));
    fireEvent.press(screen.getByLabelText('确定'));

    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
    expect(createMock.mock.calls[0][0]).toMatchObject({
      entryType: 'adjustment',
      walletId: 'credit',
      categoryId: null,
      kind: 'income',
      amount: 5000,
    });
    await waitFor(() => expect(screen.getByText('-¥150.00')).toBeTruthy());
  });

  it('设置期初余额用计算器键盘算表达式并写入 user_wallets', async () => {
    renderDetail('alipay');
    fireEvent.press(screen.getByText('期初'));
    for (let i = 0; i < 3; i++) fireEvent.press(screen.getByLabelText('backspace'));
    fireEvent.press(screen.getByLabelText('8'));
    fireEvent.press(screen.getByLabelText('0'));
    fireEvent.press(screen.getByLabelText('0'));
    fireEvent.press(screen.getByLabelText('operator-+'));
    fireEvent.press(screen.getByLabelText('8'));
    fireEvent.press(screen.getByLabelText('8'));
    fireEvent.press(screen.getByLabelText('.'));
    fireEvent.press(screen.getByLabelText('8'));
    fireEvent.press(screen.getByLabelText('8'));
    fireEvent.press(screen.getByLabelText('确定'));

    await waitFor(() => expect(walletService.upsertInitial).toHaveBeenCalled());
    expect((walletService.upsertInitial as jest.Mock).mock.calls[0][1]).toMatchObject({
      kind: 'alipay',
      initialBalance: 88888,
    });
  });

  it('顶部切换钱包直接 setParams 切换而不压栈', () => {
    renderDetail('credit');
    const alipayButtons = screen.getAllByLabelText('支付宝');
    fireEvent.press(alipayButtons[0]);
    expect(navigation.setParams).toHaveBeenCalledWith({ kind: 'alipay' });
    expect(navigation.navigate).not.toHaveBeenCalledWith(
      'WalletDetail',
      expect.anything(),
    );
  });
});
