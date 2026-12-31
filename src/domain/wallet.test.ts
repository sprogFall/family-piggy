import type { Transaction, UserWallet } from '@/types/domain';

import {
  WALLET_KINDS,
  buildAdjustmentDraft,
  computeWalletBalances,
  earliestInitialAt,
  initialConfigOf,
  parseWalletBalanceExpression,
  isNormalTransaction,
  isWalletKind,
  netWalletAssets,
  validateTransfer,
  walletEntryTransactions,
} from './wallet';

const tx = (partial: Partial<Transaction> & { id: string }): Transaction => ({
  ledgerId: 'l1',
  categoryId: 'c1',
  entryType: 'normal',
  walletId: null,
  toWalletId: null,
  kind: 'expense',
  amount: 100,
  currency: 'CNY',
  tagNames: [],
  note: '',
  attributes: { reimbursement: false },
  images: [],
  occurredAt: '2026-12-20T04:00:00.000Z',
  createdBy: 'u1',
  ...partial,
});

describe('固定钱包桶常量与判定', () => {
  it('固定为支付宝、微信、信用卡、储蓄卡、现金五个桶', () => {
    expect(WALLET_KINDS).toEqual(['alipay', 'wechat', 'credit', 'debit', 'cash']);
  });

  it('isWalletKind 只接受合法桶编码', () => {
    expect(isWalletKind('credit')).toBe(true);
    expect(isWalletKind('bank')).toBe(false);
    expect(isWalletKind(null)).toBe(false);
    expect(isWalletKind(undefined)).toBe(false);
  });

  it('isNormalTransaction 把缺省 entryType 的旧缓存视为普通收支', () => {
    expect(isNormalTransaction(tx({ id: 'a' }))).toBe(true);
    expect(isNormalTransaction({ entryType: undefined })).toBe(true);
    expect(isNormalTransaction({ entryType: 'transfer' })).toBe(false);
    expect(isNormalTransaction({ entryType: 'adjustment' })).toBe(false);
  });
});

describe('computeWalletBalances 余额推导', () => {
  it('无配置行时默认期初为 0，支出减、收入加、转账转出减转入加', () => {
    const balances = computeWalletBalances('u1', [], [
      tx({ id: '1', walletId: 'alipay', kind: 'expense', amount: 3000 }),
      tx({ id: '2', walletId: 'alipay', kind: 'income', amount: 10000 }),
      // 充值/还款：支付宝 -> 信用卡 5000
      tx({
        id: '3',
        entryType: 'transfer',
        categoryId: null,
        kind: 'expense',
        walletId: 'alipay',
        toWalletId: 'credit',
        amount: 5000,
      }),
      tx({ id: '4', walletId: 'wechat', kind: 'expense', amount: 888 }),
    ]);

    expect(balances.alipay).toBe(-3000 + 10000 - 5000);
    expect(balances.credit).toBe(5000);
    expect(balances.wechat).toBe(-888);
    expect(balances.debit).toBe(0);
    expect(balances.cash).toBe(0);
  });

  it('信用卡欠款记负：期初欠款为负，消费加重欠款，还款转账冲减欠款，净资产自动抵扣', () => {
    const wallets: UserWallet[] = [
      { kind: 'credit', initialBalance: -300000, initialAt: '2026-12-01T00:00:00.000Z' },
      { kind: 'debit', initialBalance: 500000, initialAt: '2026-12-01T00:00:00.000Z' },
    ];
    const balances = computeWalletBalances('u1', wallets, [
      tx({ id: '1', walletId: 'credit', kind: 'expense', amount: 20000 }),
      tx({
        id: '2',
        entryType: 'transfer',
        categoryId: null,
        kind: 'expense',
        walletId: 'debit',
        toWalletId: 'credit',
        amount: 300000,
      }),
    ]);

    // 信用卡：-3000 - 200 + 3000 = -200（欠 200）
    expect(balances.credit).toBe(-20000);
    // 储蓄卡：5000 - 3000 = 2000
    expect(balances.debit).toBe(200000);
    // 其余三个桶未设置期初（默认 0），净资产 = -200 + 2000 = 1800
    expect(netWalletAssets(balances)).toBe(180000);
  });

  it('期初时间点之前的流水不影响余额，之后的才计入', () => {
    const wallets: UserWallet[] = [
      { kind: 'alipay', initialBalance: 200000, initialAt: '2026-12-20T00:00:00.000Z' },
    ];
    const balances = computeWalletBalances('u1', wallets, [
      tx({ id: 'old', walletId: 'alipay', kind: 'expense', amount: 99900, occurredAt: '2026-12-19T23:59:59.000Z' }),
      tx({ id: 'on', walletId: 'alipay', kind: 'expense', amount: 1000, occurredAt: '2026-12-20T00:00:00.000Z' }),
    ]);
    expect(balances.alipay).toBe(200000 - 1000);
  });

  it('只统计本人的钱包流水：家庭账本里家人选的同名桶不影响我的余额', () => {
    const balances = computeWalletBalances('u1', [], [
      tx({ id: 'mine', walletId: 'alipay', kind: 'expense', amount: 1000, createdBy: 'u1' }),
      tx({ id: 'spouse', walletId: 'alipay', kind: 'expense', amount: 5000, createdBy: 'u2' }),
      tx({
        id: 'spouse-in',
        entryType: 'transfer',
        categoryId: null,
        toWalletId: 'alipay',
        walletId: 'wechat',
        amount: 8000,
        createdBy: 'u2',
      }),
    ]);
    expect(balances.alipay).toBe(-1000);
    expect(balances.wechat).toBe(0);
  });

  it('非人民币流水与未关联钱包的流水不计入桶余额', () => {
    const balances = computeWalletBalances('u1', [], [
      tx({ id: 'usd', walletId: 'alipay', kind: 'expense', currency: 'USD', amount: 2000 }),
      tx({ id: 'no-wallet', walletId: null, kind: 'expense', amount: 500 }),
    ]);
    expect(balances.alipay).toBe(0);
  });

  it('已报销的支出仍然真实扣过钱包余额，不因标记已报销而回补', () => {
    const balances = computeWalletBalances('u1', [], [
      tx({
        id: 'reimbursed',
        walletId: 'credit',
        kind: 'expense',
        amount: 12000,
        attributes: { reimbursement: true, reimbursed: true },
      }),
    ]);
    expect(balances.credit).toBe(-12000);
  });

  it('余额校准（adjustment）按 kind 正负调整余额但不计入收支统计语义', () => {
    const balances = computeWalletBalances('u1', [], [
      tx({ id: 'a1', entryType: 'adjustment', categoryId: null, walletId: 'cash', kind: 'income', amount: 5000 }),
      tx({ id: 'a2', entryType: 'adjustment', categoryId: null, walletId: 'cash', kind: 'expense', amount: 2000 }),
    ]);
    expect(balances.cash).toBe(3000);
  });

  it('initialConfigOf 与 earliestInitialAt 正确处理部分桶已配置的情况', () => {
    expect(initialConfigOf([], 'cash')).toEqual({
      initialBalance: 0,
      initialAt: '1970-01-01T00:00:00.000Z',
    });
    const wallets: UserWallet[] = [
      { kind: 'alipay', initialBalance: 100, initialAt: '2026-12-20T00:00:00.000Z' },
    ];
    // 还有桶未配置（默认从 1970 起算全部关联流水），拉取范围需从 epoch 起保证不漏
    expect(earliestInitialAt(wallets)).toBe('1970-01-01T00:00:00.000Z');
    expect(
      earliestInitialAt(
        WALLET_KINDS.map((kind) => ({
          kind,
          initialBalance: 0,
          initialAt: kind === 'alipay' ? '2026-12-20T00:00:00.000Z' : '2026-12-18T08:00:00.000Z',
        })),
      ),
    ).toBe('2026-12-18T08:00:00.000Z');
  });
});

describe('walletEntryTransactions 桶内流水列表', () => {
  it('包含本桶的转入转出与普通收支，排除他人与其他桶，按时间倒序且只含期初之后', () => {
    const wallets: UserWallet[] = [
      { kind: 'credit', initialBalance: 0, initialAt: '2026-12-10T00:00:00.000Z' },
    ];
    const list = walletEntryTransactions('u1', 'credit', wallets, [
      tx({ id: 'before', walletId: 'credit', occurredAt: '2026-12-01T00:00:00.000Z' }),
      tx({ id: 'out', walletId: 'credit', entryType: 'transfer', categoryId: null, toWalletId: 'debit', amount: 200, occurredAt: '2026-12-12T00:00:00.000Z' }),
      tx({ id: 'in', walletId: 'debit', entryType: 'transfer', categoryId: null, toWalletId: 'credit', amount: 300, occurredAt: '2026-12-15T00:00:00.000Z' }),
      tx({ id: 'spend', walletId: 'credit', amount: 100, occurredAt: '2026-12-20T00:00:00.000Z' }),
      tx({ id: 'other-bucket', walletId: 'wechat', amount: 100, occurredAt: '2026-12-21T00:00:00.000Z' }),
      tx({ id: 'spouse', walletId: 'credit', amount: 100, createdBy: 'u2', occurredAt: '2026-12-22T00:00:00.000Z' }),
    ]);
    expect(list.map((item) => item.id)).toEqual(['spend', 'in', 'out']);
  });
});

describe('validateTransfer 与 buildAdjustmentDraft', () => {
  it('校验转出/转入必填、不能相同、金额必须为正整数分', () => {
    expect(validateTransfer(null, 'credit', 1000)).toBe('请选择转出和转入钱包');
    expect(validateTransfer('alipay', null, 1000)).toBe('请选择转出和转入钱包');
    expect(validateTransfer('alipay', 'alipay', 1000)).toBe('转出和转入钱包不能相同');
    expect(validateTransfer('alipay', 'credit', 0)).toBe('请输入正确的金额');
    expect(validateTransfer('alipay', 'credit', null)).toBe('请输入正确的金额');
    expect(validateTransfer('alipay', 'credit', 1000)).toBeNull();
  });

  it('按差额方向生成校准分录，差额为 0 时无需生成', () => {
    expect(buildAdjustmentDraft(10000, 12500)).toEqual({ kind: 'income', amount: 2500 });
    expect(buildAdjustmentDraft(10000, 8000)).toEqual({ kind: 'expense', amount: 2000 });
    expect(buildAdjustmentDraft(10000, 10000)).toBeNull();
  });
});

describe('parseWalletBalanceExpression 钱包带符号余额输入', () => {
  it('支持负数欠款、0 与加减乘除表达式，非法输入返回 null', () => {
    expect(parseWalletBalanceExpression('-3000')).toBe(-300000);
    expect(parseWalletBalanceExpression('0')).toBe(0);
    expect(parseWalletBalanceExpression('-2000+500')).toBe(-150000);
    expect(parseWalletBalanceExpression('2000+500')).toBe(250000);
    expect(parseWalletBalanceExpression('')).toBeNull();
    expect(parseWalletBalanceExpression('-')).toBeNull();
    expect(parseWalletBalanceExpression('1÷0')).toBeNull();
  });
});
