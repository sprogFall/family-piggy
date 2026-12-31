import { Ionicons } from '@expo/vector-icons';
import { Pressable, Text, View } from 'react-native';

import { WALLET_KINDS, WALLET_META, type WalletKind } from '@/domain/wallet';
import { formatCompactMoney, formatMoney } from '@/domain/money';
import { useSettingsStore } from '@/stores/settings.store';
import { makeStyles, fontSize, radius, space, useColors } from '@/theme';
import { WALLET_VISUALS } from '@/theme/icons';

const AMOUNT_MASK = '****';

interface Props {
  balances: Record<WalletKind, number>;
  netAssets: number;
  /** 是否已设置过期初余额（未设置时展示轻提示引导点桶设置） */
  hasInitialConfig: boolean;
  onPressWallet: (kind: WalletKind) => void;
  onPressTransfer: () => void;
}

/** 概览页的「我的钱包」卡：一眼看 5 个固定桶余额/欠款与净资产，点桶进明细 */
export const WalletCard = ({
  balances,
  netAssets,
  hasInitialConfig,
  onPressWallet,
  onPressTransfer,
}: Props) => {
  const styles = useStyles();
  const colors = useColors();
  const amountsHidden = useSettingsStore((state) => state.amountsHidden);

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.titleWrap}>
          <Ionicons name="wallet-outline" size={18} color={colors.primary} />
          <Text style={styles.title}>我的钱包</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="钱包转账"
          hitSlop={8}
          style={styles.transferButton}
          onPress={onPressTransfer}
        >
          <Ionicons name="swap-horizontal" size={15} color={colors.primary} />
          <Text style={styles.transferText}>转账</Text>
        </Pressable>
      </View>

      <View style={styles.grid}>
        {WALLET_KINDS.map((kind) => {
          const balance = balances[kind];
          const isDebt = kind === 'credit' && balance < 0;
          const visual = WALLET_VISUALS[kind];
          return (
            <Pressable
              key={kind}
              accessibilityRole="button"
              accessibilityLabel={`查看${WALLET_META[kind].label}`}
              style={styles.cell}
              onPress={() => onPressWallet(kind)}
            >
              <View style={[styles.iconWrap, { backgroundColor: `${visual.color}1F` }]}>
                <Ionicons name={visual.icon} size={16} color={visual.color} />
              </View>
              <Text style={styles.cellLabel}>{WALLET_META[kind].label}</Text>
              <Text
                style={[styles.cellAmount, isDebt ? styles.debtAmount : null]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {amountsHidden ? AMOUNT_MASK : formatCompactMoney(balance, 'CNY')}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.footer}>
        <Text style={styles.netLabel}>净资产（人民币）</Text>
        <Text style={styles.netValue}>
          {amountsHidden ? AMOUNT_MASK : formatMoney(netAssets, 'CNY')}
        </Text>
      </View>
      {!hasInitialConfig ? (
        <Text style={styles.initHint}>点上方账户可设置当前余额作为期初，之后自动随流水更新</Text>
      ) : null}
    </View>
  );
};

const useStyles = makeStyles((colors) => ({
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    paddingHorizontal: space(4),
    paddingVertical: space(3.5),
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  titleWrap: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: space(1.5),
  },
  title: {
    color: colors.text,
    fontSize: fontSize.md,
    fontWeight: '600',
  },
  transferButton: {
    alignItems: 'center',
    backgroundColor: colors.primaryLight,
    borderRadius: radius.round,
    flexDirection: 'row',
    gap: 2,
    paddingHorizontal: space(2.5),
    paddingVertical: space(1),
  },
  transferText: {
    color: colors.primary,
    fontSize: fontSize.xs,
    fontWeight: '600',
  },
  grid: {
    flexDirection: 'row',
    marginTop: space(3),
  },
  cell: {
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
  },
  iconWrap: {
    alignItems: 'center',
    borderRadius: radius.round,
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  cellLabel: {
    color: colors.textSecondary,
    fontSize: fontSize.xs,
    marginTop: space(1.5),
  },
  cellAmount: {
    color: colors.text,
    fontSize: fontSize.xs,
    fontWeight: '600',
    marginTop: 2,
  },
  debtAmount: {
    color: colors.danger,
  },
  footer: {
    alignItems: 'center',
    borderTopColor: colors.border,
    borderTopWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: space(3),
    paddingTop: space(2.5),
  },
  netLabel: {
    color: colors.textSecondary,
    fontSize: fontSize.sm,
  },
  netValue: {
    color: colors.text,
    fontSize: fontSize.md,
    fontWeight: '700',
  },
  initHint: {
    color: colors.textTertiary,
    fontSize: fontSize.xs,
    marginTop: space(1.5),
  },
}));
