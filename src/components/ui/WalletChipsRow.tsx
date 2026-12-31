import { Ionicons } from '@expo/vector-icons';
import { Pressable, Text, View } from 'react-native';

import { WALLET_KINDS, WALLET_META, type WalletKind } from '@/domain/wallet';
import { makeStyles, fontSize, radius, space, useColors } from '@/theme';
import { WALLET_VISUALS } from '@/theme/icons';

interface Props {
  label: string;
  value: WalletKind | null;
  onChange: (next: WalletKind | null) => void;
  /** 再次点击已选项是否取消关联；转账选择器传 false */
  allowClear?: boolean;
  /** 需要禁选/隐藏的桶（例如转入钱包排除转出桶） */
  exclude?: WalletKind | null;
}

/** 固定 5 钱包桶的一行平铺选择器：点一下选中，不弹窗 */
export const WalletChipsRow = ({
  label,
  value,
  onChange,
  allowClear = true,
  exclude = null,
}: Props) => {
  const styles = useStyles();
  const colors = useColors();

  return (
    <View style={styles.container}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.row}>
        {WALLET_KINDS.map((kind) => {
          const selected = value === kind;
          const disabled = exclude === kind;
          const visual = WALLET_VISUALS[kind];
          const iconColor = selected
            ? colors.white
            : disabled
              ? colors.textTertiary
              : visual.color;
          return (
            <Pressable
              key={kind}
              accessibilityRole="button"
              accessibilityLabel={WALLET_META[kind].label}
              accessibilityState={{ selected, disabled }}
              style={[
                styles.chip,
                selected ? styles.chipSelected : null,
                disabled ? styles.chipDisabled : null,
              ]}
              onPress={() => {
                if (disabled) return;
                if (selected) {
                  if (allowClear) onChange(null);
                  return;
                }
                onChange(kind);
              }}
            >
              <Ionicons name={visual.icon} size={17} color={iconColor} />
              <Text
                style={[
                  styles.chipText,
                  selected ? styles.chipTextSelected : null,
                  disabled ? styles.chipTextDisabled : null,
                ]}
                numberOfLines={1}
              >
                {WALLET_META[kind].label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
};

const useStyles = makeStyles((colors) => ({
  container: {
    paddingHorizontal: space(4),
    paddingTop: space(2),
  },
  label: {
    color: colors.textSecondary,
    fontSize: fontSize.sm,
    fontWeight: '600',
    marginBottom: space(2),
  },
  row: {
    flexDirection: 'row',
    gap: space(1.5),
  },
  chip: {
    alignItems: 'center',
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.md,
    borderWidth: 1,
    flex: 1,
    gap: 2,
    paddingVertical: space(1.5),
  },
  chipSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipDisabled: {
    backgroundColor: colors.bg,
    borderColor: colors.border,
    opacity: 0.45,
  },
  chipText: {
    color: colors.text,
    fontSize: fontSize.xs,
  },
  chipTextSelected: {
    color: colors.white,
    fontWeight: '600',
  },
  chipTextDisabled: {
    color: colors.textTertiary,
  },
}));
