import { fireEvent, render, screen } from '@testing-library/react-native';

import type { WalletKind } from '@/domain/wallet';
import { useSettingsStore } from '@/stores/settings.store';

import { WalletCard } from './WalletCard';

const balances: Record<WalletKind, number> = {
  alipay: 123050,
  wechat: 4500,
  credit: -300000,
  debit: 880000,
  cash: 20000,
};

describe('WalletCard', () => {
  beforeEach(() => {
    useSettingsStore.setState({ amountsHidden: false });
  });

  it('展示 5 个桶余额（信用卡欠款标负）与净资产，点击桶回调 onPressWallet', () => {
    const onPressWallet = jest.fn();
    const onPressTransfer = jest.fn();
    render(
      <WalletCard
        balances={balances}
        netAssets={828050}
        hasInitialConfig={false}
        onPressWallet={onPressWallet}
        onPressTransfer={onPressTransfer}
      />,
    );

    expect(screen.getByText('¥1,231')).toBeTruthy();
    expect(screen.getByText('-¥3,000')).toBeTruthy();
    expect(screen.getByText('¥8,280.50')).toBeTruthy();
    expect(screen.getByText(/点上方账户可设置当前余额/)).toBeTruthy();

    fireEvent.press(screen.getByLabelText('查看信用卡'));
    expect(onPressWallet).toHaveBeenCalledWith('credit');
    fireEvent.press(screen.getByLabelText('钱包转账'));
    expect(onPressTransfer).toHaveBeenCalledTimes(1);
  });

  it('开启隐藏金额后金额显示星号', () => {
    useSettingsStore.setState({ amountsHidden: true });
    render(
      <WalletCard
        balances={balances}
        netAssets={828050}
        hasInitialConfig
        onPressWallet={jest.fn()}
        onPressTransfer={jest.fn()}
      />,
    );
    expect(screen.getAllByText('****').length).toBe(6);
  });
});
