import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fullDateLabelOf } from '@/domain/dates';
import { formatMoney } from '@/domain/money';
import { WALLET_META } from '@/domain/wallet';
import { useActiveCategories, useCreatorLabel } from '@/hooks/useActiveLedgerData';
import { showAlert } from '@/lib/alert';
import { getErrorMessage } from '@/lib/errors';
import type { RootStackParamList } from '@/navigation/types';
import { transactionImageService } from '@/services/transaction-image.service';
import { transactionService } from '@/services/transaction.service';
import { selectTransactionById, useTransactionStore } from '@/stores/transaction.store';
import { KIND_LABEL, type Transaction } from '@/types/domain';
import { fontSize, makeStyles, radius, space, useColors } from '@/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'TransactionPreview'>;

export const TransactionPreviewScreen = ({ navigation, route }: Props) => {
  const styles = useStyles();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const categories = useActiveCategories();
  const creatorLabelOf = useCreatorLabel();
  const cachedTransaction = useTransactionStore((state) =>
    selectTransactionById(state, route.params.transactionId),
  );
  const [fetched, setFetched] = useState<Transaction | null>(null);
  const [loadingRemote, setLoadingRemote] = useState(!cachedTransaction);
  const transaction = cachedTransaction ?? fetched ?? undefined;
  const removeTransaction = useTransactionStore((state) => state.remove);
  const [removing, setRemoving] = useState(false);
  const [missing, setMissing] = useState(false);

  // 本地缓存未命中（如从个人钱包明细打开其它账本流水）时按 ID 回源
  useEffect(() => {
    if (cachedTransaction || !loadingRemote) return;
    let active = true;
    void transactionService
      .getById(route.params.transactionId)
      .then((found) => {
        if (!active) return;
        setFetched(found);
        setLoadingRemote(false);
      })
      .catch(() => {
        if (active) setLoadingRemote(false);
      });
    return () => {
      active = false;
    };
  }, [cachedTransaction, loadingRemote, route.params.transactionId]);

  useEffect(() => {
    if (!transaction && !loadingRemote && !removing && !missing) {
      setMissing(true);
      showAlert('提示', '账单不存在或已删除', [{ text: '返回', onPress: () => navigation.goBack() }]);
    }
  }, [loadingRemote, missing, navigation, removing, transaction]);

  if (!transaction) {
    return <View style={styles.container} />;
  }

  const isTransfer = transaction.entryType === 'transfer';
  const isAdjustment = transaction.entryType === 'adjustment';
  const isNormalEntry = !isTransfer && !isAdjustment;
  const category = isNormalEntry
    ? categories.find((item) => item.id === transaction.categoryId)
    : undefined;
  const tagNames = transaction.tagNames.filter((name) => name !== '');
  const creatorName = creatorLabelOf(transaction.createdBy);
  const isIncome = transaction.kind === 'income';
  const showReimbursement = isNormalEntry && transaction.attributes.reimbursement;
  const detailDate = fullDateLabelOf(transaction.occurredAt);
  const walletName = transaction.walletId ? WALLET_META[transaction.walletId].label : '';
  const fromName = transaction.walletId ? WALLET_META[transaction.walletId].label : '';
  const toName = transaction.toWalletId ? WALLET_META[transaction.toWalletId].label : '';

  const heroText = isTransfer
    ? formatMoney(transaction.amount, transaction.currency)
    : formatMoney(isAdjustment && !isIncome ? -transaction.amount : transaction.amount, transaction.currency, {
        signed: isIncome,
      });
  const heroMeta = isTransfer
    ? `转账 · ${fromName} → ${toName}`
    : isAdjustment
      ? `余额调整 · ${walletName}`
      : `${KIND_LABEL[transaction.kind]} · ${category?.name ?? '未知分类'}`;
  const deleteTitle = isTransfer ? '删除转账' : isAdjustment ? '删除余额调整' : '删除账单';
  const deleteMessage = isTransfer
    ? '删除后转出与转入钱包余额将同步恢复，确定删除吗？'
    : '删除后不可恢复，确定删除吗？';

  const confirmRemove = () => {
    if (removing) return;
    const transactionId = transaction.id;
    const ledgerId = transaction.ledgerId;
    const imageUrls = transaction.images;
    showAlert(deleteTitle, deleteMessage, [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          setRemoving(true);
          void removeTransaction(transactionId, ledgerId)
            .then(() => {
              if (imageUrls.length > 0) {
                void transactionImageService.remove(imageUrls).catch(() => undefined);
              }
              navigation.goBack();
            })
            .catch((error: unknown) => {
              setRemoving(false);
              showAlert('删除失败', getErrorMessage(error));
            });
        },
      },
    ]);
  };

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + space(3) }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="返回"
          hitSlop={12}
          onPress={() => navigation.goBack()}
        >
          <Ionicons name="chevron-back" size={26} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>账单预览</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        style={styles.body}
        contentContainerStyle={styles.bodyContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.hero}>
          <Text style={[styles.heroAmount, isIncome && isNormalEntry ? styles.income : null]}>
            {heroText}
          </Text>
          <Text style={styles.heroMeta}>{heroMeta}</Text>
        </View>

        <View style={styles.card}>
          {isNormalEntry ? (
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>标签</Text>
              <View style={styles.tagList}>
                {tagNames.length > 0 ? (
                  tagNames.map((name, index) => (
                    <View key={`${name}-${index}`} style={styles.tagChip}>
                      <Text style={styles.tagChipText}>{name}</Text>
                    </View>
                  ))
                ) : (
                  <Text style={styles.detailValue}>无</Text>
                )}
              </View>
            </View>
          ) : null}
          {isTransfer ? (
            <>
              <DetailRow label="转出钱包" value={fromName} />
              <DetailRow label="转入钱包" value={toName} />
            </>
          ) : null}
          {isAdjustment && walletName ? <DetailRow label="调整钱包" value={walletName} /> : null}
          {isNormalEntry && walletName ? <DetailRow label="钱包" value={walletName} /> : null}
          <DetailRow label="备注" value={transaction.note || '无'} />
          <DetailRow label="日期" value={detailDate} />
          {creatorName ? <DetailRow label="记录人" value={creatorName} /> : null}
          {showReimbursement ? <DetailRow label="记账类型" value="报销" /> : null}
        </View>

        {transaction.images.length > 0 ? (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>图片</Text>
            <View style={styles.images}>
              {transaction.images.map((uri, index) => (
                <Image
                  key={uri}
                  accessibilityLabel={`账单图片 ${index + 1}`}
                  source={{ uri }}
                  style={styles.image}
                />
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + space(3) }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="修改"
          disabled={removing}
          style={({ pressed }) => [
            styles.editButton,
            removing && styles.disabled,
            pressed && styles.pressed,
          ]}
          onPress={() => navigation.navigate('AddTransaction', { transactionId: transaction.id })}
        >
          <Text style={styles.editButtonText}>修改</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="删除"
          disabled={removing}
          style={({ pressed }) => [
            styles.deleteButton,
            removing && styles.disabled,
            pressed && styles.pressed,
          ]}
          onPress={confirmRemove}
        >
          <Text style={styles.deleteButtonText}>删除</Text>
        </Pressable>
      </View>
    </View>
  );
};

const DetailRow = ({ label, value }: { label: string; value: string }) => {
  const styles = useStyles();
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </View>
  );
};

const useStyles = makeStyles((colors) => ({
  body: {
    flex: 1,
  },
  bodyContent: {
    paddingBottom: space(4),
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.md,
    marginHorizontal: space(4),
    marginTop: space(3),
    paddingHorizontal: space(4),
    paddingVertical: space(2),
  },
  container: {
    backgroundColor: colors.bg,
    flex: 1,
  },
  deleteButton: {
    alignItems: 'center',
    borderColor: colors.danger,
    borderRadius: radius.md,
    borderWidth: 1,
    flex: 1,
    height: 48,
    justifyContent: 'center',
  },
  deleteButtonText: {
    color: colors.danger,
    fontSize: fontSize.md,
    fontWeight: '600',
  },
  detailLabel: {
    color: colors.textSecondary,
    fontSize: fontSize.sm,
    width: 72,
  },
  detailRow: {
    flexDirection: 'row',
    gap: space(2),
    paddingVertical: space(2),
  },
  detailValue: {
    color: colors.text,
    flex: 1,
    fontSize: fontSize.md,
  },
  tagChip: {
    backgroundColor: colors.primaryLight,
    borderColor: colors.primary,
    borderRadius: radius.round,
    borderWidth: 1,
    paddingHorizontal: space(2.5),
    paddingVertical: 2,
  },
  tagChipText: {
    color: colors.primaryDark,
    fontSize: fontSize.sm,
    fontWeight: '500',
  },
  tagList: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space(1.5),
  },
  disabled: {
    opacity: 0.5,
  },
  editButton: {
    alignItems: 'center',
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    flex: 1,
    height: 48,
    justifyContent: 'center',
  },
  editButtonText: {
    color: colors.white,
    fontSize: fontSize.md,
    fontWeight: '600',
  },
  footer: {
    backgroundColor: colors.card,
    borderTopColor: colors.border,
    borderTopWidth: 1,
    flexDirection: 'row',
    gap: space(3),
    paddingHorizontal: space(4),
    paddingTop: space(3),
  },
  header: {
    alignItems: 'center',
    backgroundColor: colors.bg,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: space(3),
    paddingHorizontal: space(4),
  },
  headerSpacer: {
    width: 26,
  },
  hero: {
    alignItems: 'center',
    paddingHorizontal: space(4),
    paddingVertical: space(6),
  },
  heroAmount: {
    color: colors.text,
    fontSize: fontSize.xxl,
    fontWeight: '700',
  },
  heroMeta: {
    color: colors.textSecondary,
    fontSize: fontSize.sm,
    marginTop: space(1),
  },
  image: {
    borderRadius: radius.md,
    height: 96,
    width: 96,
  },
  images: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space(2),
  },
  income: {
    color: colors.income,
  },
  pressed: {
    opacity: 0.8,
  },
  sectionTitle: {
    color: colors.textSecondary,
    fontSize: fontSize.sm,
    fontWeight: '600',
    marginBottom: space(2),
  },
  title: {
    color: colors.text,
    fontSize: fontSize.lg,
    fontWeight: '600',
  },
}));
