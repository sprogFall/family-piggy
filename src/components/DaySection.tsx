import { Text, View } from 'react-native';

import { formatMoney } from '@/domain/money';
import type { DayGroup } from '@/domain/statement';
import type { Category, Transaction } from '@/types/domain';
import { makeStyles, fontSize, space } from '@/theme';

import { SwipeableTransactionRow } from './SwipeableTransactionRow';
import { TransactionRow } from './TransactionRow';

interface Props {
  group: DayGroup;
  categories: Category[];
  onRowPress?: (transaction: Transaction) => void;
  onEdit?: (transaction: Transaction) => void;
  onDelete?: (transaction: Transaction) => void;
  /** 右滑确认报销 / 取消报销；不传则不提供右滑报销操作 */
  onReimburse?: (transaction: Transaction, reimbursed: boolean) => void;
  /** 记录人标注（家庭账本由调用方提供；返回 null 则不展示） */
  creatorNameOf?: (transaction: Transaction) => string | null;
  /** 只读模式：不展示左滑编辑 / 删除，仅保留点击预览 */
  readOnly?: boolean;
}

export const DaySection = ({
  group,
  categories,
  onRowPress,
  onEdit,
  onDelete,
  onReimburse,
  creatorNameOf,
  readOnly = false,
}: Props) => {
  const styles = useStyles();
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={styles.day}>{group.label}</Text>
        <View style={styles.headerRight}>
          <Text style={styles.sum}>{group.count}笔</Text>
          {group.expense > 0 ? (
            <Text style={styles.sum}>支 {formatMoney(group.expense, group.currency)}</Text>
          ) : null}
          {group.income > 0 ? (
            <Text style={[styles.sum, styles.income]}>
              收 {formatMoney(group.income, group.currency)}
            </Text>
          ) : null}
        </View>
      </View>
      {group.transactions.map((tx) => {
        const category = tx.categoryId !== null ? categoryById.get(tx.categoryId) : undefined;
        const isTransfer = tx.entryType === 'transfer';
        const isAdjustment = tx.entryType === 'adjustment';
        const commonProps = {
          transaction: tx,
          categoryName: isTransfer
            ? '转账'
            : isAdjustment
              ? '余额调整'
              : (category?.name ?? '未知分类'),
          iconKey: isTransfer
            ? 'swap-horizontal'
            : isAdjustment
              ? 'wallet'
              : (category?.icon ?? 'ellipsis-horizontal'),
          tagNames: tx.tagNames,
          showTime: true,
          createdByName: creatorNameOf?.(tx) ?? null,
          onPress: () => onRowPress?.(tx),
        };
        return readOnly ? (
          <TransactionRow key={tx.id} {...commonProps} />
        ) : (
          <SwipeableTransactionRow
            key={tx.id}
            {...commonProps}
            onEdit={() => onEdit?.(tx)}
            onDelete={() => onDelete?.(tx)}
            onReimburse={
              onReimburse && !isTransfer && !isAdjustment
                ? (reimbursed) => onReimburse(tx, reimbursed)
                : undefined
            }
          />
        );
      })}
    </View>
  );
};

const useStyles = makeStyles((colors) => ({
  day: {
    color: colors.text,
    fontSize: fontSize.sm,
    fontWeight: '600',
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: space(1),
  },
  headerRight: {
    flexDirection: 'row',
    gap: space(3),
  },
  income: {
    color: colors.income,
  },
  section: {
    backgroundColor: colors.card,
    borderRadius: 12,
    marginBottom: space(3),
    paddingHorizontal: space(3),
    paddingTop: space(2),
  },
  sum: {
    color: colors.textSecondary,
    fontSize: fontSize.sm,
  },
}));
