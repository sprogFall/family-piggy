import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';

import { DaySection } from '@/components/DaySection';
import { EmptyState } from '@/components/EmptyState';
import { AppHeader } from '@/components/ui/AppHeader';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { PromptModal } from '@/components/ui/PromptModal';
import { WalletChipsRow } from '@/components/ui/WalletChipsRow';
import { WALLET_CURRENCY, WALLET_META, buildAdjustmentDraft, computeWalletBalances, initialConfigOf, walletEntryTransactions } from '@/domain/wallet';
import { formatCents, formatMoney, parseNonNegativeCents } from '@/domain/money';
import { groupByDay } from '@/domain/statement';
import { useActiveLedger } from '@/hooks/useActiveLedgerData';
import { showAlert } from '@/lib/alert';
import { getErrorMessage } from '@/lib/errors';
import type { RootStackParamList } from '@/navigation/types';
import { transactionImageService } from '@/services/transaction-image.service';
import { useAuthStore } from '@/stores/auth.store';
import { useCategoryStore } from '@/stores/category.store';
import { useSettingsStore } from '@/stores/settings.store';
import { useToastStore } from '@/stores/toast.store';
import { useTransactionStore } from '@/stores/transaction.store';
import { useWalletStore } from '@/stores/wallet.store';
import type { Transaction } from '@/types/domain';
import { makeStyles, fontSize, radius, space } from '@/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'WalletDetail'>;

type ModalMode = 'initial' | 'calibrate' | null;

export const WalletDetailScreen = ({ navigation, route }: Props) => {
  const styles = useStyles();
  const { kind } = route.params;
  const meta = WALLET_META[kind];
  const userId = useAuthStore((state) => state.session?.user.id);
  const activeLedger = useActiveLedger();

  const initialWallets = useWalletStore((state) => state.wallets);
  const entries = useWalletStore((state) => state.entries);
  const loadWallets = useWalletStore((state) => state.load);
  const subscribeWallets = useWalletStore((state) => state.subscribe);
  const setInitialBalance = useWalletStore((state) => state.setInitialBalance);

  const byLedger = useCategoryStore((state) => state.byLedger);
  const loadCategories = useCategoryStore((state) => state.load);
  const removeTransaction = useTransactionStore((state) => state.remove);
  const showToast = useToastStore((state) => state.show);
  const lastWallet = useSettingsStore((state) => state.wallet);
  const [modalMode, setModalMode] = useState<ModalMode>(null);
  const requestedLedgers = useRef(new Set<string>());

  useFocusEffect(
    useCallback(() => {
      if (!userId) return undefined;
      void loadWallets(userId);
      return subscribeWallets(userId);
    }, [userId, loadWallets, subscribeWallets]),
  );

  const list = useMemo(
    () => (userId ? walletEntryTransactions(userId, kind, initialWallets, entries) : []),
    [entries, initialWallets, kind, userId],
  );

  // 钱包流水可能来自多个账本：把出现过的账本分类补齐，保证明细行显示准确分类名
  useEffect(() => {
    for (const tx of list) {
      if (!byLedger[tx.ledgerId] && !requestedLedgers.current.has(tx.ledgerId)) {
        requestedLedgers.current.add(tx.ledgerId);
        void loadCategories(tx.ledgerId).catch(() => undefined);
      }
    }
  }, [byLedger, list, loadCategories]);

  const categories = useMemo(() => Object.values(byLedger).flat(), [byLedger]);
  const balance = useMemo(
    () => (userId ? computeWalletBalances(userId, initialWallets, entries)[kind] : 0),
    [entries, initialWallets, kind, userId],
  );
  const initialConfig = initialConfigOf(initialWallets, kind);
  const groups = useMemo(() => groupByDay(list), [list]);
  const hasForeign = list.some((tx) => tx.currency !== WALLET_CURRENCY);
  const debtCents = kind === 'credit' && balance < 0 ? -balance : 0;
  const repaySource = lastWallet !== 'credit' ? lastWallet : 'debit';

  const modalInitialValue = useMemo(() => {
    if (modalMode === 'initial') {
      const value = kind === 'credit' ? Math.abs(initialConfig.initialBalance) : initialConfig.initialBalance;
      return formatCents(Math.max(value, 0), { thousands: false });
    }
    if (modalMode === 'calibrate') {
      return formatCents(Math.max(debtCents || balance, 0), { thousands: false });
    }
    return '';
  }, [balance, debtCents, initialConfig.initialBalance, kind, modalMode]);

  const submitModal = (value: string) => {
    const cents = parseNonNegativeCents(value);
    if (cents === null) {
      showAlert('提示', '请输入正确的金额（元）');
      return;
    }
    if (modalMode === 'initial') {
      const signed = kind === 'credit' ? -cents : cents;
      void setInitialBalance(kind, signed)
        .then(() => showToast('期初设置已保存'))
        .catch((error: unknown) => showAlert('保存失败', getErrorMessage(error)));
      return;
    }
    if (modalMode === 'calibrate') {
      const targetSigned = kind === 'credit' ? -cents : cents;
      const draft = buildAdjustmentDraft(balance, targetSigned);
      if (!draft) {
        showToast('账面与实际一致，无需调整');
        return;
      }
      if (!activeLedger) {
        showAlert('提示', '请先选择账本');
        return;
      }
      const diffText = draft.kind === 'income' ? `+${formatCents(draft.amount)}` : `-${formatCents(draft.amount)}`;
      void useTransactionStore
        .getState()
        .add({
          ledgerId: activeLedger.id,
          categoryId: null,
          entryType: 'adjustment',
          walletId: kind,
          toWalletId: null,
          kind: draft.kind,
          amount: draft.amount,
          currency: WALLET_CURRENCY,
          tagNames: [],
          note: `余额校准差额 ${diffText}`,
          attributes: { reimbursement: false },
          images: [],
          occurredAt: new Date().toISOString(),
        })
        .then(() => showToast('余额已校准'))
        .catch((error: unknown) => showAlert('校准失败', getErrorMessage(error)));
    }
  };

  const confirmDelete = (tx: Transaction) => {
    showAlert('删除流水', '删除后钱包余额会同步恢复或扣减，确定删除吗？', [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          void removeTransaction(tx.id, tx.ledgerId)
            .then(() => {
              if (tx.images.length > 0) {
                void transactionImageService.remove(tx.images).catch(() => undefined);
              }
            })
            .catch((error: unknown) => showAlert('删除失败', getErrorMessage(error)));
        },
      },
    ]);
  };

  return (
    <View style={styles.container}>
      <AppHeader title={meta.label} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <WalletChipsRow
          label="切换钱包"
          value={kind}
          allowClear={false}
          onChange={(next) => {
            if (next) navigation.setParams({ kind: next });
          }}
        />

        <View style={styles.summaryCard}>
          <Text style={styles.balanceLabel}>
            {kind === 'credit' && balance < 0 ? '当前欠款（人民币）' : '当前余额（人民币）'}
          </Text>
          <Text style={[styles.balanceValue, balance < 0 && kind !== 'credit' ? styles.negative : null]}>
            {formatMoney(kind === 'credit' && balance < 0 ? -balance : balance, WALLET_CURRENCY)}
          </Text>
          <Text style={styles.initialMeta}>
            {initialWallets.some((w) => w.kind === kind)
              ? `期初 ${formatMoney(initialConfig.initialBalance, WALLET_CURRENCY)} · 自 ${initialConfig.initialAt.slice(0, 10)} 起累计流水`
              : '未设置期初 · 默认从 ¥0.00 起累计全部关联流水'}
          </Text>

          <View style={styles.buttonRow}>
            <PrimaryButton
              title="校准"
              variant="secondary"
              style={styles.button}
              onPress={() => setModalMode('calibrate')}
            />
            <PrimaryButton
              title="期初"
              variant="secondary"
              style={styles.button}
              onPress={() => setModalMode('initial')}
            />
            {kind === 'credit' ? (
              <PrimaryButton
                title="还款"
                style={[styles.button, styles.buttonFlex]}
                onPress={() =>
                  navigation.navigate('AddTransaction', {
                    initialTab: 'transfer',
                    fromWallet: repaySource,
                    toWallet: 'credit',
                    initialAmount: debtCents > 0 ? formatCents(debtCents, { thousands: false }) : undefined,
                  })
                }
              />
            ) : (
              <PrimaryButton
                title="转账"
                style={[styles.button, styles.buttonFlex]}
                onPress={() =>
                  navigation.navigate('AddTransaction', {
                    initialTab: 'transfer',
                    fromWallet: kind,
                  })
                }
              />
            )}
          </View>
        </View>

        {hasForeign ? (
          <Text style={styles.hint}>外币流水不计入人民币钱包余额</Text>
        ) : null}

        <Text style={styles.sectionTitle}>关联流水（{list.length}）</Text>
        {groups.length === 0 ? (
          <EmptyState icon="wallet-outline" message="暂无关联该钱包的流水" />
        ) : (
          groups.map((group) => (
            <DaySection
              key={group.key}
              group={group}
              categories={categories}
              onRowPress={(tx) => navigation.navigate('TransactionPreview', { transactionId: tx.id })}
              onEdit={(tx) => navigation.navigate('AddTransaction', { transactionId: tx.id })}
              onDelete={confirmDelete}
            />
          ))
        )}
      </ScrollView>

      <PromptModal
        visible={modalMode !== null}
        onClose={() => setModalMode(null)}
        title={
          modalMode === 'initial'
            ? kind === 'credit'
              ? '设置期初欠款（元）'
              : '设置期初余额（元）'
            : kind === 'credit'
              ? '校准当前欠款（元）'
              : '校准当前余额（元）'
        }
        initialValue={modalInitialValue}
        placeholder="0.00"
        onSubmit={submitModal}
      />
    </View>
  );
};

const useStyles = makeStyles((colors) => ({
  balanceLabel: {
    color: colors.textSecondary,
    fontSize: fontSize.sm,
  },
  balanceValue: {
    color: colors.text,
    fontSize: fontSize.xxl,
    fontWeight: '700',
    marginTop: space(1),
  },
  button: {
    flex: 1,
  },
  buttonFlex: {
    flex: 1.4,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: space(2),
    marginTop: space(4),
  },
  container: {
    backgroundColor: colors.bg,
    flex: 1,
  },
  content: {
    paddingBottom: space(8),
  },
  hint: {
    color: colors.textTertiary,
    fontSize: fontSize.xs,
    marginTop: space(2),
    paddingHorizontal: space(4),
  },
  initialMeta: {
    color: colors.textTertiary,
    fontSize: fontSize.xs,
    marginTop: space(2),
  },
  negative: {
    color: colors.danger,
  },
  sectionTitle: {
    color: colors.textSecondary,
    fontSize: fontSize.sm,
    fontWeight: '600',
    marginBottom: space(2),
    marginTop: space(4),
    paddingHorizontal: space(4),
  },
  summaryCard: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    marginHorizontal: space(3),
    marginTop: space(3),
    padding: space(4),
  },
}));
