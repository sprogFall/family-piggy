/**
 * 个人固定 5 钱包桶（支付宝 / 微信 / 信用卡 / 储蓄卡 / 现金）纯计算。
 *
 * 不变量：
 * - 桶归个人（createdBy）而非账本所有：家人在同账本记同名桶不影响本人余额；
 * - 余额 = 期初余额 + 期初时间点之后本人关联本桶流水产生的净变动，不跨币种相加（固定桶按 CNY 口径）；
 * - 信用卡余额以正负号表达资产/负债：负数即欠款，还款转账把资金桶的钱转到信用卡桶冲减负数；
 * - 报销标记不影响钱包实付：钱确实从桶里出去过，报销到账另记收入/转入。
 */

import { evaluateAmountExpression } from './amount-input';
import type { CurrencyCode } from './currency';
import type { Transaction, UserWallet } from '@/types/domain';

export const WALLET_KINDS = ['alipay', 'wechat', 'credit', 'debit', 'cash'] as const;

export type WalletKind = (typeof WALLET_KINDS)[number];

export const WALLET_CURRENCY: CurrencyCode = 'CNY';

export const EPOCH_ISO = '1970-01-01T00:00:00.000Z';

export interface WalletMeta {
  label: string;
  isCredit: boolean;
}

export const WALLET_META: Record<WalletKind, WalletMeta> = {
  alipay: { label: '支付宝', isCredit: false },
  wechat: { label: '微信', isCredit: false },
  credit: { label: '信用卡', isCredit: true },
  debit: { label: '储蓄卡', isCredit: false },
  cash: { label: '现金', isCredit: false },
};

export const isWalletKind = (value: unknown): value is WalletKind =>
  typeof value === 'string' && (WALLET_KINDS as readonly string[]).includes(value);

/** 本地旧快照可能没有 entryType，缺省一律按 normal 处理 */
export const isNormalTransaction = (tx: { entryType?: string | null }): boolean =>
  tx.entryType !== 'transfer' && tx.entryType !== 'adjustment';

export const initialConfigOf = (
  wallets: UserWallet[],
  kind: WalletKind,
): { initialBalance: number; initialAt: string } => {
  const found = wallets.find((wallet) => wallet.kind === kind);
  if (!found) return { initialBalance: 0, initialAt: EPOCH_ISO };
  return { initialBalance: found.initialBalance, initialAt: found.initialAt };
};

const timeOf = (iso: string): number => new Date(iso).getTime();

/** 拉取钱包流水时的起始时间下界：只要还有桶未配置（默认从 epoch 起算），就必须从 epoch 拉取 */
export const earliestInitialAt = (wallets: UserWallet[]): string => {
  const hasUnconfigured = WALLET_KINDS.some((kind) =>
    wallets.every((wallet) => wallet.kind !== kind),
  );
  if (hasUnconfigured || wallets.length === 0) return EPOCH_ISO;
  let min = timeOf(wallets[0].initialAt);
  for (const wallet of wallets) {
    const t = timeOf(wallet.initialAt);
    if (!Number.isNaN(t) && (Number.isNaN(min) || t < min)) min = t;
  }
  return Number.isNaN(min) ? EPOCH_ISO : new Date(min).toISOString();
};

/** 单笔流水对指定桶的余额净影响（不含创建人 / 期初时间过滤，由上层统一裁剪） */
export const walletDeltaFor = (tx: Transaction, kind: WalletKind): number => {
  if (tx.currency !== WALLET_CURRENCY) return 0;
  if (tx.entryType === 'transfer') {
    let delta = 0;
    if (tx.walletId === kind) delta -= tx.amount;
    if (tx.toWalletId === kind) delta += tx.amount;
    return delta;
  }
  if (tx.walletId !== kind) return 0;
  return tx.kind === 'income' ? tx.amount : -tx.amount;
};

/** 计算 5 个桶各自当前余额（分，有符号）：只累计 createdBy === userId 且 >= 各桶 initialAt 的流水 */
export const computeWalletBalances = (
  userId: string,
  wallets: UserWallet[],
  entries: Transaction[],
): Record<WalletKind, number> => {
  const balances = {} as Record<WalletKind, number>;
  for (const kind of WALLET_KINDS) balances[kind] = 0;

  const initialAtByKind: Record<WalletKind, string> = {} as Record<WalletKind, string>;
  for (const kind of WALLET_KINDS) {
    const config = initialConfigOf(wallets, kind);
    balances[kind] = config.initialBalance;
    initialAtByKind[kind] = config.initialAt;
  }

  for (const tx of entries) {
    if (tx.createdBy !== userId) continue;
    const occurredTime = timeOf(tx.occurredAt);
    if (Number.isNaN(occurredTime)) continue;
    for (const kind of WALLET_KINDS) {
      if (occurredTime < timeOf(initialAtByKind[kind])) continue;
      balances[kind] += walletDeltaFor(tx, kind);
    }
  }
  return balances;
};

/** 净资产 = 五个桶有符号余额之和（信用卡负余额自动抵扣） */
export const netWalletAssets = (balances: Record<WalletKind, number>): number =>
  WALLET_KINDS.reduce((sum, kind) => sum + balances[kind], 0);

/** 某桶在期初时间之后关联到的本人流水（含转入转出与校准），按发生时间倒序 */
export const walletEntryTransactions = (
  userId: string,
  kind: WalletKind,
  wallets: UserWallet[],
  entries: Transaction[],
): Transaction[] => {
  const initialTime = timeOf(initialConfigOf(wallets, kind).initialAt);
  return entries
    .filter((tx) => {
      if (tx.createdBy !== userId) return false;
      if (tx.walletId !== kind && tx.toWalletId !== kind) return false;
      const occurredTime = timeOf(tx.occurredAt);
      return !Number.isNaN(occurredTime) && occurredTime >= initialTime;
    })
    .sort((a, b) => (a.occurredAt < b.occurredAt ? 1 : a.occurredAt > b.occurredAt ? -1 : 0));
};

export const validateTransfer = (
  from: WalletKind | null,
  to: WalletKind | null,
  amountCents: number | null,
): string | null => {
  if (!from || !to) return '请选择转出和转入钱包';
  if (from === to) return '转出和转入钱包不能相同';
  if (amountCents === null || !Number.isInteger(amountCents) || amountCents <= 0) {
    return '请输入正确的金额';
  }
  return null;
};

/** 解析钱包期初/校准输入（支持负数欠款、0 与四则运算表达式），返回带符号整数分；非法返回 null */
export const parseWalletBalanceExpression = (expression: string): number | null => {
  const evaluated = evaluateAmountExpression(expression);
  if (evaluated === null) return null;
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(evaluated);
  if (!match) return null;
  const [, sign, yuanText, fenText = ''] = match;
  const cents = Number(yuanText) * 100 + Number((fenText + '00').slice(0, 2));
  return sign === '-' ? -cents : cents;
};

/** 余额校准差额分录：目标高于账面补一笔收入，低于账面补一笔支出；差额为 0 返回 null */
export const buildAdjustmentDraft = (
  currentBalance: number,
  targetBalance: number,
): { kind: 'income' | 'expense'; amount: number } | null => {
  const diff = targetBalance - currentBalance;
  if (diff === 0) return null;
  return { kind: diff > 0 ? 'income' : 'expense', amount: Math.abs(diff) };
};
