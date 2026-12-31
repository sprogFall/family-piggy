import { useEffect, useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';

import { evaluateAmountExpression, formatEvaluatedAmount } from '@/domain/amount-input';
import { parseWalletBalanceExpression } from '@/domain/wallet';
import { showAlert } from '@/lib/alert';
import { makeStyles, fontSize, radius, space, useColors } from '@/theme';

import { AmountKeypad } from './AmountKeypad';

interface Props {
  visible: boolean;
  title: string;
  hint?: string;
  /** 打开弹窗时预填的余额表达式（带符号元字符串，如 "-3000"） */
  initialValue: string;
  submitLabel?: string;
  onClose: () => void;
  /** 校验通过后回调带符号的整数分（欠款为负） */
  onSubmit: (cents: number) => void;
}

/**
 * 钱包期初 / 校准专用金额弹窗：
 * 直接复用记一笔的计算器键盘（支持负号与加减乘除），不走系统输入法；
 * 金额本身带符号：信用卡欠款直接填负数，不再要求用户「填正数再自动取反」。
 */
export const WalletBalanceModal = ({
  visible,
  title,
  hint,
  initialValue,
  submitLabel = '确定',
  onClose,
  onSubmit,
}: Props) => {
  const styles = useStyles();
  const colors = useColors();
  const [value, setValue] = useState(initialValue);

  useEffect(() => {
    if (visible) setValue(initialValue);
  }, [initialValue, visible]);

  const result = evaluateAmountExpression(value);
  const binaryExpression = value.replace(/^-/, '');
  const showResult = /[+\-×÷]/.test(binaryExpression) && result !== null;
  const displayValue = showResult
    ? formatEvaluatedAmount(result)
    : value === ''
      ? '0.00'
      : value;

  const handleSubmit = () => {
    const cents = parseWalletBalanceExpression(value);
    if (cents === null) {
      showAlert('提示', '请输入正确的金额；欠款请填写负数，如 -3000');
      return;
    }
    onSubmit(cents);
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.mask} onPress={onClose}>
        <Pressable style={styles.card} onPress={(event) => event.stopPropagation()}>
          <View style={styles.header}>
            <Text style={styles.title}>{title}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="取消"
              hitSlop={8}
              onPress={onClose}
            >
              <Text style={styles.cancelText}>取消</Text>
            </Pressable>
          </View>

          <View style={styles.amountBox}>
            <Text style={styles.symbol}>¥</Text>
            <View style={styles.amountTextWrap}>
              <Text
                testID="wallet-balance-value"
                style={[styles.amountValue, value === '' ? styles.placeholder : null]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {displayValue}
              </Text>
              {showResult ? (
                <Text style={styles.expression} numberOfLines={1}>
                  {value}
                </Text>
              ) : null}
            </View>
          </View>

          {hint ? <Text style={styles.hint}>{hint}</Text> : null}

          <AmountKeypad
            value={value}
            onChange={setValue}
            onSubmit={handleSubmit}
            submitLabel={submitLabel}
            allowNegative
          />
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const useStyles = makeStyles((colors) => ({
  mask: {
    alignItems: 'center',
    backgroundColor: colors.scrim,
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: space(4),
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    overflow: 'hidden',
    paddingTop: space(4),
    width: '100%',
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: space(4),
  },
  title: {
    color: colors.text,
    flex: 1,
    fontSize: fontSize.lg,
    fontWeight: '600',
  },
  cancelText: {
    color: colors.textSecondary,
    fontSize: fontSize.md,
  },
  amountBox: {
    alignItems: 'center',
    flexDirection: 'row',
    marginTop: space(3),
    minHeight: 56,
    paddingHorizontal: space(4),
  },
  symbol: {
    color: colors.text,
    fontSize: fontSize.xl,
    fontWeight: '600',
    marginRight: space(2),
  },
  amountTextWrap: {
    flex: 1,
  },
  amountValue: {
    color: colors.text,
    fontSize: fontSize.display,
    fontWeight: '700',
  },
  placeholder: {
    color: colors.textTertiary,
  },
  expression: {
    color: colors.textSecondary,
    fontSize: fontSize.sm,
  },
  hint: {
    color: colors.textTertiary,
    fontSize: fontSize.xs,
    marginBottom: space(2),
    marginTop: space(1),
    paddingHorizontal: space(4),
  },
}));
