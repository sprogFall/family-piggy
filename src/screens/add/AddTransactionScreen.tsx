import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import RNDateTimePicker from '@react-native-community/datetimepicker';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Keyboard, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AmountKeypad } from '@/components/ui/AmountKeypad';
import { AmountPanel } from '@/components/ui/AmountPanel';
import { CategoryGrid } from '@/components/ui/CategoryGrid';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { CurrencyPickerSheet } from '@/components/ui/CurrencyPickerSheet';
import { LoadingView } from '@/components/ui/LoadingView';
import { RecurringScheduleSheet } from '@/components/ui/RecurringScheduleSheet';
import { SegmentedTabs } from '@/components/ui/SegmentedTabs';
import { TagSelector } from '@/components/ui/TagSelector';
import { WalletChipsRow } from '@/components/ui/WalletChipsRow';
import {
  TransactionExtrasFields,
  initialTransactionImageDrafts,
} from '@/components/ui/TransactionExtrasFields';
import { evaluateAmountExpression } from '@/domain/amount-input';
import type { CurrencyCode } from '@/domain/currency';
import { entryDateLabel } from '@/domain/dates';
import { formatCents, parseAmountToCents } from '@/domain/money';
import {
  deviceTimeZone,
  formatRecurringSchedule,
  isSameRecurringSchedule,
  nextRunDate,
  validateRecurringSchedule,
} from '@/domain/recurring';
import type { TransactionImageDraft } from '@/domain/transaction-images';
import { useActiveLedger, useActiveCategories, useActiveTags } from '@/hooks/useActiveLedgerData';
import { showAlert } from '@/lib/alert';
import { getErrorMessage } from '@/lib/errors';
import type { RootStackParamList } from '@/navigation/types';
import { transactionImageService } from '@/services/transaction-image.service';
import { transactionService } from '@/services/transaction.service';
import { useAuthStore } from '@/stores/auth.store';
import { useCategoryStore } from '@/stores/category.store';
import {
  selectRecurringRuleById,
  useRecurringRuleStore,
} from '@/stores/recurring-rule.store';
import { useSettingsStore } from '@/stores/settings.store';
import { useTagStore } from '@/stores/tag.store';
import { useToastStore } from '@/stores/toast.store';
import { selectTransactionById, useTransactionStore } from '@/stores/transaction.store';
import { validateTransfer, type WalletKind } from '@/domain/wallet';
import type { RecurringSchedule, Tag, Transaction, TxKind } from '@/types/domain';
import { fontSize, makeStyles, space, useColors } from '@/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'AddTransaction'>;

type EntryTab = TxKind | 'transfer';

const KIND_TABS: { key: EntryTab; label: string }[] = [
  { key: 'expense' as const, label: '支出' },
  { key: 'income' as const, label: '收入' },
  { key: 'transfer' as const, label: '转账' },
];

/** 默认转入桶：避开默认转出桶（储蓄卡互转是常见默认场景） */
const defaultTargetFor = (from: WalletKind): WalletKind => (from === 'debit' ? 'alipay' : 'debit');

export const AddTransactionScreen = ({ navigation, route }: Props) => {
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const colors = useColors();
  /** 编辑模式：从账单列表携带 transactionId 进入；不在当前账本缓存时异步回源 */
  const cachedEditing = useTransactionStore((state) =>
    selectTransactionById(state, route.params?.transactionId),
  );
  const [fetchedEditing, setFetchedEditing] = useState<Transaction | null>(null);
  const editing = cachedEditing ?? fetchedEditing ?? undefined;
  const editingRule = useRecurringRuleStore((state) =>
    selectRecurringRuleById(state, route.params?.recurringRuleId),
  );
  const isEditingRule = Boolean(editingRule);
  const sessionUserId = useAuthStore((state) => state.session?.user.id);

  const defaultWallet = useSettingsStore((state) => state.wallet);
  const rememberWallet = useSettingsStore((state) => state.setWallet);
  const initialFrom = route.params?.fromWallet ?? defaultWallet;

  const [entryTab, setEntryTab] = useState<EntryTab>(() => {
    if (editing?.entryType === 'transfer') return 'transfer';
    if (editing) return editing.kind;
    if (editingRule) return editingRule.kind;
    return route.params?.initialTab ?? 'expense';
  });
  const isTransferMode = entryTab === 'transfer';
  const isAdjustmentEdit = editing?.entryType === 'adjustment';
  const kind: TxKind = entryTab === 'income' ? 'income' : 'expense';
  const [walletId, setWalletId] = useState<WalletKind | null>(
    editing ? editing.walletId : initialFrom,
  );
  const [fromWallet, setFromWallet] = useState<WalletKind | null>(
    editing?.entryType === 'transfer' ? editing.walletId : initialFrom,
  );
  const [toWallet, setToWallet] = useState<WalletKind | null>(
    editing?.entryType === 'transfer'
      ? editing.toWalletId
      : route.params?.toWallet ?? defaultTargetFor(initialFrom),
  );
  const [categoryId, setCategoryId] = useState<string | null>(
    editingRule?.categoryId ?? editing?.categoryId ?? null,
  );
  const [amount, setAmount] = useState(
    editingRule
      ? formatCents(editingRule.amount, { thousands: false })
      : editing
        ? formatCents(editing.amount, { thousands: false })
        : (route.params?.initialAmount ?? ''),
  );
  const [tagNames, setTagNames] = useState<string[]>(editingRule?.tagNames ?? editing?.tagNames ?? []);
  const [note, setNote] = useState(editingRule?.note ?? editing?.note ?? '');
  const [reimbursement, setReimbursement] = useState(
    editingRule?.attributes.reimbursement ?? editing?.attributes.reimbursement ?? false,
  );
  const [images, setImages] = useState<TransactionImageDraft[]>(() =>
    initialTransactionImageDrafts(editingRule?.images ?? editing?.images ?? []),
  );
  const [date, setDate] = useState(() => {
    if (editing) return new Date(editing.occurredAt);
    const initialDate = route.params?.initialDate ? new Date(route.params.initialDate) : null;
    return initialDate && !Number.isNaN(initialDate.getTime()) ? initialDate : new Date();
  });
  const [showPicker, setShowPicker] = useState(false);
  const [showCurrencyPicker, setShowCurrencyPicker] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [recurringEnabled, setRecurringEnabled] = useState(
    (route.params?.startRecurring === true || Boolean(route.params?.recurringRuleId)) &&
      route.params?.initialTab !== 'transfer',
  );
  const [schedule, setSchedule] = useState<RecurringSchedule | null>(editingRule?.schedule ?? null);
  const [showScheduleSheet, setShowScheduleSheet] = useState(route.params?.startRecurring === true);
  /** 金额键盘默认展开；备注输入获得焦点时隐藏，点击金额区域再唤起 */
  const [keypadVisible, setKeypadVisible] = useState(true);

  const ledger = useActiveLedger();
  const categories = useActiveCategories();
  /** 标签隶属于分类：未选分类时不展示、也不能新增 */
  const tags = useActiveTags(categoryId);
  const selectedTagIds = useMemo(
    () =>
      tagNames
        .map((name) => tags.find((tag) => tag.name === name)?.id)
        .filter((id): id is string => id !== undefined),
    [tagNames, tags],
  );
  const loadCategories = useCategoryStore((state) => state.load);
  const loadTags = useTagStore((state) => state.load);
  const ensureTag = useTagStore((state) => state.ensure);
  const removeTag = useTagStore((state) => state.remove);
  const addTransaction = useTransactionStore((state) => state.add);
  const updateTransaction = useTransactionStore((state) => state.update);
  const removeTransaction = useTransactionStore((state) => state.remove);
  const addRecurringRule = useRecurringRuleStore((state) => state.create);
  const updateRecurringRule = useRecurringRuleStore((state) => state.update);
  const showToast = useToastStore((state) => state.show);
  const defaultCurrency = useSettingsStore((state) => state.currency);
  const rememberCurrency = useSettingsStore((state) => state.setCurrency);
  const [currency, setCurrency] = useState<CurrencyCode>(
    editingRule?.currency ?? editing?.currency ?? defaultCurrency,
  );

  useFocusEffect(
    useCallback(() => {
      if (!ledger) return;
      void loadCategories(ledger.id);
      void loadTags(ledger.id).catch(() => undefined);
    }, [ledger?.id]),
  );

  // 带 transactionId 进入但不在当前账本缓存（如钱包明细跨账本进入）：先按 ID 回源，找不到才返回
  useEffect(() => {
    const transactionId = route.params?.transactionId;
    if (transactionId && !cachedEditing) {
      void transactionService
        .getById(transactionId)
        .then((found) => {
          if (!found) {
            showAlert('提示', '账单不存在或已删除');
            navigation.goBack();
            return;
          }
          setFetchedEditing(found);
        })
        .catch((error: unknown) => {
          showAlert('提示', getErrorMessage(error));
          navigation.goBack();
        });
    }
    if (route.params?.recurringRuleId && !editingRule) {
      showAlert('提示', '定时记账不存在或已删除');
      navigation.goBack();
    }
    // 仅在挂载时判断一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 异步回源到达时回填编辑字段
  useEffect(() => {
    if (!fetchedEditing) return;
    setEntryTab(fetchedEditing.entryType === 'transfer' ? 'transfer' : fetchedEditing.kind);
    setCategoryId(fetchedEditing.categoryId);
    setAmount(formatCents(fetchedEditing.amount, { thousands: false }));
    setTagNames(fetchedEditing.tagNames);
    setNote(fetchedEditing.note);
    setReimbursement(fetchedEditing.attributes.reimbursement);
    setImages(initialTransactionImageDrafts(fetchedEditing.images));
    setCurrency(fetchedEditing.currency);
    setDate(new Date(fetchedEditing.occurredAt));
    setWalletId(fetchedEditing.walletId);
    if (fetchedEditing.entryType === 'transfer') {
      setFromWallet(fetchedEditing.walletId);
      setToWallet(fetchedEditing.toWalletId);
    }
  }, [fetchedEditing]);

  // 编辑定时记账：缓存中的规则晚于页面到达时回填一次
  useEffect(() => {
    if (!editingRule) return;
    setEntryTab(editingRule.kind);
    setCategoryId(editingRule.categoryId);
    setAmount(formatCents(editingRule.amount, { thousands: false }));
    setTagNames(editingRule.tagNames);
    setNote(editingRule.note);
    setReimbursement(editingRule.attributes.reimbursement);
    setImages(initialTransactionImageDrafts(editingRule.images));
    setCurrency(editingRule.currency);
    setSchedule(editingRule.schedule);
    setRecurringEnabled(true);
    // 仅在规则 ID 变化时回填，避免覆盖用户正在编辑的字段
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingRule?.id]);

  const kindCategories = categories.filter((category) => category.kind === kind);
  const isRecurringMode =
    (recurringEnabled || isEditingRule) && !isTransferMode && !isAdjustmentEdit;
  const recurringScheduleLabel = schedule ? formatRecurringSchedule(schedule) : null;
  /** 新建普通流水时才展示「再记一笔」；编辑 / 定时记账 / 转账 / 余额校准不适用 */
  const canContinueAdding = !editing && !isRecurringMode && !isTransferMode;

  const changeEntryTab = (next: EntryTab) => {
    setEntryTab(next);
    setCategoryId(null);
    // 标签隶属于分类，切换类型后原分类与标签都不再适用
    setTagNames([]);
    if (next === 'transfer') setRecurringEnabled(false);
  };

  const changeNormalWallet = (next: WalletKind | null) => {
    setWalletId(next);
    if (next) rememberWallet(next);
  };

  const changeFromWallet = (next: WalletKind | null) => {
    setFromWallet(next);
    if (!next) return;
    rememberWallet(next);
    // 转出桶与当前转入桶撞车时自动顺延转入桶，避免卡在非法同桶状态
    if (toWallet === next) setToWallet(defaultTargetFor(next));
  };

  const changeCategory = (nextId: string) => {
    setCategoryId(nextId);
    // 每个分类有自己的标签集合，换分类后清空已选标签
    setTagNames([]);
  };

  const changeCurrency = (next: CurrencyCode) => {
    setCurrency(next);
    // 记住本次选择，下次记账默认沿用
    rememberCurrency(next);
  };

  const createTag = (name: string) => {
    if (!ledger || !categoryId) return;
    void ensureTag({ ledgerId: ledger.id, categoryId, name })
      .then((tag) =>
        setTagNames((current) => (current.includes(tag.name) ? current : [...current, tag.name])),
      )
      .catch((error: unknown) =>
        showAlert('标签保存失败', error instanceof Error ? error.message : '请稍后再试'),
      );
  };

  const confirmRemoveTag = (tag: Tag) => {
    if (!ledger) return;
    const ledgerId = ledger.id;
    showAlert('删除标签', `删除后已记账单不受影响，只是之后不能再复用「${tag.name}」，确定删除吗？`, [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          void removeTag(tag.id, ledgerId)
            .then(() => setTagNames((current) => current.filter((name) => name !== tag.name)))
            .catch((error: unknown) =>
              showAlert('删除失败', error instanceof Error ? error.message : '请稍后再试'),
            );
        },
      },
    ]);
  };

  const submit = async (mode: 'finish' | 'continue' = 'finish') => {
    const evaluatedAmount = evaluateAmountExpression(amount);
    const cents = evaluatedAmount === null ? null : parseAmountToCents(evaluatedAmount);
    if (!ledger) {
      showAlert('提示', '请先选择账本');
      return;
    }
    if (isTransferMode) {
      const transferError = validateTransfer(fromWallet, toWallet, cents);
      if (transferError) {
        showAlert('提示', transferError);
        return;
      }
    } else if (isAdjustmentEdit) {
      if (!walletId) {
        showAlert('提示', '请选择调整的钱包');
        return;
      }
      if (cents === null) {
        showAlert('提示', '请输入正确的金额');
        return;
      }
    } else {
      if (!categoryId) {
        showAlert('提示', '请选择分类');
        return;
      }
      if (cents === null) {
        showAlert('提示', '请输入正确的金额');
        return;
      }
    }

    if (isRecurringMode) {
      const scheduleError = validateRecurringSchedule(schedule);
      if (scheduleError) {
        showAlert('提示', scheduleError);
        setShowScheduleSheet(true);
        return;
      }
    }

    const ledgerId = ledger.id;
    setSubmitting(true);
    let uploadedImageUrls: string[] = [];

    try {
      let imageUrls = images
        .filter((image) => image.remote)
        .map((image) => image.uri);
      const localImages = images.filter((image) => !image.remote);

      if (localImages.length > 0) {
        if (!sessionUserId) throw new Error('未登录');
        uploadedImageUrls = await transactionImageService.upload(
          ledgerId,
          sessionUserId,
          localImages.map((image) => ({
            uri: image.uri,
            mimeType: image.mimeType ?? null,
          })),
        );
        const uploadedQueue = [...uploadedImageUrls];
        imageUrls = images.flatMap((image) => {
          if (image.remote) return [image.uri];
          const uploaded = uploadedQueue.shift();
          return uploaded ? [uploaded] : [];
        });
      }

      if (isRecurringMode && schedule) {
        const rulePayload = {
          categoryId: categoryId as string,
          kind,
          amount: cents as number,
          currency,
          tagNames,
          note: note.trim(),
          attributes: { ...(editingRule?.attributes ?? {}), reimbursement },
          images: imageUrls,
          schedule,
          timeZone: editingRule?.timeZone ?? deviceTimeZone(),
          nextRunOn:
            editingRule && isSameRecurringSchedule(editingRule.schedule, schedule)
              ? editingRule.nextRunOn
              : nextRunDate(schedule),
        };

        if (editingRule) {
          await updateRecurringRule(editingRule.id, ledgerId, rulePayload);
        } else {
          await addRecurringRule({ ledgerId, ...rulePayload });
        }

        const removedRuleImages = (editingRule?.images ?? []).filter(
          (url) => !imageUrls.includes(url),
        );
        if (removedRuleImages.length > 0) {
          void transactionImageService.remove(removedRuleImages).catch(() => undefined);
        }

        showToast(editingRule ? '定时记账已保存' : '定时记账已创建');
        navigation.goBack();
        return;
      }

      const occurredAt = date.toISOString();
      const payload = isTransferMode
        ? {
            categoryId: null,
            entryType: 'transfer' as const,
            walletId: fromWallet,
            toWalletId: toWallet,
            kind: 'expense' as const,
            amount: cents as number,
            currency,
            tagNames: [],
            note: note.trim(),
            attributes: { reimbursement: false },
            images: imageUrls,
            occurredAt,
          }
        : isAdjustmentEdit
          ? {
              categoryId: null,
              entryType: 'adjustment' as const,
              walletId,
              toWalletId: null,
              // 校准方向（补差/减差）由编辑前的 kind 保留，用户只改差额大小
              kind: editing?.kind ?? ('expense' as const),
              amount: cents as number,
              currency,
              tagNames: [],
              note: note.trim(),
              attributes: { reimbursement: false },
              images: imageUrls,
              occurredAt,
            }
          : {
              categoryId: categoryId as string,
              entryType: 'normal' as const,
              walletId,
              toWalletId: null,
              kind,
              amount: cents as number,
              currency,
              tagNames,
              note: note.trim(),
              // 编辑时保留数据库里预留的其它记账类型字段，只覆盖当前 UI 支持的报销
              attributes: { ...(editing?.attributes ?? {}), reimbursement },
              images: imageUrls,
              occurredAt,
            };

      if (editing) {
        // 跨账本（钱包明细）编辑时按流水所属账本刷新缓存
        await updateTransaction(editing.id, editing.ledgerId, payload);
      } else {
        await addTransaction({ ledgerId, ...payload });
      }

      const removedImages = (editing?.images ?? []).filter((url) => !imageUrls.includes(url));
      if (removedImages.length > 0) {
        void transactionImageService.remove(removedImages).catch(() => undefined);
      }

      showToast(editing ? '已保存' : '记账成功');
      if (mode === 'continue' && canContinueAdding) {
        navigation.replace('AddTransaction', { initialDate: occurredAt });
      } else {
        navigation.goBack();
      }
    } catch (error) {
      if (uploadedImageUrls.length > 0) {
        void transactionImageService.remove(uploadedImageUrls).catch(() => undefined);
      }
      showAlert(
        isRecurringMode ? '定时记账失败' : editing ? '保存失败' : '记账失败',
        error instanceof Error ? error.message : '请稍后再试',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const confirmRemove = () => {
    if (!editing) return;
    const ledgerId = editing.ledgerId;
    const savedImages = editing.images;
    showAlert('删除账单', '删除后不可恢复，确定删除吗？', [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          void removeTransaction(editing.id, ledgerId)
            .then(() => {
              if (savedImages.length > 0) {
                void transactionImageService.remove(savedImages).catch(() => undefined);
              }
              navigation.goBack();
            })
            .catch((error: unknown) =>
              showAlert('删除失败', error instanceof Error ? error.message : '请稍后再试'),
            );
        },
      },
    ]);
  };

  const changeRecurring = (next: boolean) => {
    if (editingRule) {
      setShowScheduleSheet(true);
      return;
    }
    setRecurringEnabled(next);
    if (next) {
      setShowScheduleSheet(true);
      return;
    }
    setSchedule(null);
  };

  if (route.params?.transactionId && !editing) {
    return (
      <View style={styles.container}>
        <LoadingView message="正在加载账单…" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + space(3) }]}>
        <Pressable hitSlop={12} onPress={() => navigation.goBack()}>
          <Ionicons name="close" size={26} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>
          {editingRule
            ? '编辑定时记账'
            : editing
              ? isTransferMode
                ? '编辑转账'
                : isAdjustmentEdit
                  ? '编辑余额调整'
                  : '编辑账单'
              : isTransferMode
                ? '转账'
                : '记一笔'}
        </Text>
        {editing ? (
          <Pressable hitSlop={12} onPress={confirmRemove}>
            <Ionicons name="trash-outline" size={22} color={colors.danger} />
          </Pressable>
        ) : (
          <View style={{ width: 26 }} />
        )}
      </View>

      {/* 顶部：左侧币种 + 金额，右侧日期，位于支出/收入之上，便于先确认币种、数额与时间 */}
      <AmountPanel
        currency={currency}
        amount={amount}
        result={evaluateAmountExpression(amount)}
        dateLabel={
          isRecurringMode
            ? (recurringScheduleLabel ?? '选择定时时间')
            : entryDateLabel(date.toISOString())
        }
        onPressCurrency={() => setShowCurrencyPicker(true)}
        onPressDate={() => (isRecurringMode ? setShowScheduleSheet(true) : setShowPicker(true))}
        onPressAmount={() => {
          Keyboard.dismiss();
          setKeypadVisible(true);
        }}
      />

      <View style={styles.actionBar}>
        {canContinueAdding ? (
          <PrimaryButton
            title="再记一笔"
            variant="secondary"
            disabled={submitting}
            style={styles.actionButton}
            onPress={() => void submit('continue')}
          />
        ) : null}
        <PrimaryButton
          title={editing || editingRule ? '保存' : '完成'}
          disabled={submitting}
          style={styles.actionButton}
          onPress={() => void submit()}
        />
      </View>

      <View style={styles.tabsCard}>
        {isAdjustmentEdit ? (
          <Text style={styles.adjustmentBanner}>余额校准 · 只调整钱包余额，不计入收支统计</Text>
        ) : (
          <SegmentedTabs items={KIND_TABS} value={entryTab} onChange={changeEntryTab} />
        )}
      </View>

      <ScrollView
        style={styles.body}
        contentContainerStyle={styles.bodyContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {isTransferMode ? (
          <>
            <Text style={styles.transferHint}>转账 / 还款只移动钱包余额，不计入收支与预算</Text>
            <WalletChipsRow
              label="转出钱包"
              value={fromWallet}
              allowClear={false}
              exclude={toWallet}
              onChange={changeFromWallet}
            />
            <WalletChipsRow
              label="转入钱包"
              value={toWallet}
              allowClear={false}
              exclude={fromWallet}
              onChange={setToWallet}
            />
          </>
        ) : null}

        {!isTransferMode && !isRecurringMode ? (
          <View>
            <WalletChipsRow
              label={isAdjustmentEdit ? '调整钱包' : '钱包（可选，再点一次取消关联）'}
              value={walletId}
              allowClear={!isAdjustmentEdit}
              onChange={changeNormalWallet}
            />
          </View>
        ) : null}

        {!isTransferMode && !isAdjustmentEdit ? (
          <>
            <CategoryGrid
              categories={kindCategories}
              selectedId={categoryId}
              onSelect={(category) => changeCategory(category.id)}
            />
            {categoryId ? (
            <TagSelector
              tags={tags}
              selectedIds={selectedTagIds}
              onToggle={(tagId) => {
                const tag = tags.find((item) => item.id === tagId);
                if (!tag) return;
                setTagNames((current) =>
                  current.includes(tag.name)
                    ? current.filter((name) => name !== tag.name)
                    : [...current, tag.name],
                );
              }}
              onCreate={createTag}
              onRemove={confirmRemoveTag}
            />
          ) : (
            <Text style={styles.tagHint}>选择分类后可为该分类添加标签</Text>
          )}
          </>
        ) : null}

        <TransactionExtrasFields
          note={note}
          onNoteChange={setNote}
          reimbursement={reimbursement}
          onReimbursementChange={setReimbursement}
          showReimbursement={!isTransferMode && !isAdjustmentEdit}
          recurring={isRecurringMode}
          onRecurringChange={
            editing || isTransferMode || isAdjustmentEdit ? undefined : changeRecurring
          }
          recurringScheduleLabel={recurringScheduleLabel}
          images={images}
          onImagesChange={setImages}
          onNoteFocus={() => setKeypadVisible(false)}
          onNoteBlur={() => setKeypadVisible(true)}
        />
      </ScrollView>

      <View style={styles.bottom}>
        {showPicker && !isRecurringMode ? (
          <RNDateTimePicker
            value={date}
            mode="date"
            onChange={(_event, selected) => {
              setShowPicker(false);
              if (selected) setDate(selected);
            }}
          />
        ) : null}

        <CurrencyPickerSheet
          visible={showCurrencyPicker}
          onClose={() => setShowCurrencyPicker(false)}
          value={currency}
          onSelect={changeCurrency}
        />

        <RecurringScheduleSheet
          visible={showScheduleSheet}
          value={schedule}
          onClose={() => {
            setShowScheduleSheet(false);
            if (!schedule && !editingRule) setRecurringEnabled(false);
          }}
          onConfirm={(next) => {
            setSchedule(next);
            setRecurringEnabled(true);
            setShowScheduleSheet(false);
          }}
        />
        {keypadVisible ? (
          <AmountKeypad
            value={amount}
            onChange={setAmount}
            onSubmit={() => void submit()}
            showSubmitButton={false}
          />
        ) : null}
      </View>
    </View>
  );
};

const useStyles = makeStyles((colors) => ({
  actionBar: {
    backgroundColor: colors.card,
    flexDirection: 'row',
    gap: space(3),
    paddingHorizontal: space(4),
    paddingVertical: space(3),
  },
  actionButton: {
    flex: 1,
  },
  body: {
    flex: 1,
  },
  adjustmentBanner: {
    color: colors.primaryDark,
    fontSize: fontSize.sm,
    fontWeight: '600',
    paddingVertical: space(3),
    textAlign: 'center',
  },
  bodyContent: {
    paddingBottom: space(2),
  },
  bottom: {
    backgroundColor: colors.card,
  },
  container: {
    backgroundColor: colors.bg,
    flex: 1,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: space(3),
    paddingHorizontal: space(4),
  },
  tabsCard: {
    backgroundColor: colors.card,
  },
  tagHint: {
    color: colors.textTertiary,
    fontSize: fontSize.sm,
    paddingHorizontal: space(4),
    paddingVertical: space(3),
  },
  transferHint: {
    color: colors.textTertiary,
    fontSize: fontSize.xs,
    paddingHorizontal: space(4),
    paddingTop: space(3),
  },
  title: {
    color: colors.text,
    fontSize: fontSize.lg,
    fontWeight: '600',
  },
}));
