import type { Transaction, TxKind } from '@/types/domain';
import { isNormalTransaction, type WalletKind } from './wallet';

/** 账单列表的记账类型筛选：已去掉「未报销」选项。 */
export type TransactionTypeFilterValue = 'all' | 'reimbursement';

export interface TransactionTypeFilterOption {
  value: TransactionTypeFilterValue;
  label: string;
}

export const TRANSACTION_TYPE_FILTER_OPTIONS: TransactionTypeFilterOption[] = [
  { value: 'all', label: '全部' },
  { value: 'reimbursement', label: '报销' },
];

export const transactionMatchesTypeFilter = (
  transaction: Transaction,
  filter: TransactionTypeFilterValue,
): boolean => {
  switch (filter) {
    case 'all':
      return true;
    case 'reimbursement':
      return transaction.attributes.reimbursement;
  }
};

/** 收入 / 支出筛选 */
export type TransactionKindFilterValue = 'all' | TxKind;

export type TransactionWalletFilterValue = 'all' | WalletKind;

export interface TransactionFilterCriteria {
  type: TransactionTypeFilterValue;
  kind: TransactionKindFilterValue;
  /** 全部记录人使用 'all' */
  createdBy: string;
  /** 按分类名 / 标签名搜索 */
  keyword: string;
  /** 按关联钱包筛选（含该桶转入/转出转账）；缺省或 'all' 表示不限 */
  wallet?: TransactionWalletFilterValue;
}

/** 组合筛选：记账类型、收入/支出、记录人、钱包、分类/标签关键词 */
export const filterTransactions = (
  transactions: Transaction[],
  criteria: TransactionFilterCriteria,
  categoryNameOf: (categoryId: string) => string,
): Transaction[] => {
  const keyword = criteria.keyword.trim().toLowerCase();
  const walletFilter = criteria.wallet ?? 'all';
  return transactions.filter((transaction) => {
    if (!transactionMatchesTypeFilter(transaction, criteria.type)) return false;
    // 支出/收入筛选只针对普通收支，转账与余额校准不属于消费或收入
    if (
      criteria.kind !== 'all' &&
      (!isNormalTransaction(transaction) || transaction.kind !== criteria.kind)
    ) {
      return false;
    }
    if (criteria.createdBy !== 'all' && transaction.createdBy !== criteria.createdBy) return false;
    if (
      walletFilter !== 'all' &&
      transaction.walletId !== walletFilter &&
      transaction.toWalletId !== walletFilter
    ) {
      return false;
    }
    if (keyword === '') return true;

    const categoryName =
      transaction.entryType === 'transfer'
        ? WALLET_META_NAME_TRANSFER
        : transaction.entryType === 'adjustment'
          ? '余额调整'
          : transaction.categoryId !== null
            ? categoryNameOf(transaction.categoryId)
            : '';
    const categoryText = categoryName.toLowerCase();
    const tagNames = transaction.tagNames.join(' ').toLowerCase();
    return categoryText.includes(keyword) || tagNames.includes(keyword);
  });
};

const WALLET_META_NAME_TRANSFER = '转账';
