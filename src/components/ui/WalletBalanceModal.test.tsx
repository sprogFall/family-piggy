import { fireEvent, render, screen } from '@testing-library/react-native';
import { TextInput } from 'react-native';

import { WalletBalanceModal } from './WalletBalanceModal';

const pressKeys = (labels: string[]) => {
  for (const label of labels) {
    fireEvent.press(screen.getByLabelText(label));
  }
};

describe('WalletBalanceModal（计算器键盘、无系统输入法）', () => {
  it('不渲染 TextInput，键盘按键直接更新金额展示', () => {
    render(
      <WalletBalanceModal
        visible
        title="校准信用卡余额"
        hint="欠款填负数"
        initialValue=""
        onClose={jest.fn()}
        onSubmit={jest.fn()}
      />,
    );

    expect(screen.UNSAFE_queryAllByType(TextInput)).toHaveLength(0);
    pressKeys(['3', '0', '0']);
    expect(screen.getByTestId('wallet-balance-value').props.children).toBe('300');
  });

  it('支持负号与加减乘除表达式，提交时换算为带符号整数分并关闭', () => {
    const onSubmit = jest.fn();
    const onClose = jest.fn();
    render(
      <WalletBalanceModal
        visible
        title="设置期初余额"
        hint="欠款填负数"
        initialValue="-200"
        onClose={onClose}
        onSubmit={onSubmit}
      />,
    );

    // 清空预填值 '-200'（4 个字符）
    pressKeys(['backspace', 'backspace', 'backspace', 'backspace']);
    pressKeys(['operator--', '2', '0', '0', '0', 'operator-+', '5', '0', '0']);
    // 实时结果展示：-2000+500 = -1500
    expect(screen.getByTestId('wallet-balance-value').props.children).toBe('-1500');

    fireEvent.press(screen.getByLabelText('确定'));
    expect(onSubmit).toHaveBeenCalledWith(-150000);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('非法表达式提交时不回调且不关闭弹窗', () => {
    const onSubmit = jest.fn();
    const onClose = jest.fn();
    render(
      <WalletBalanceModal
        visible
        title="设置期初余额"
        hint="欠款填负数"
        initialValue=""
        onClose={onClose}
        onSubmit={onSubmit}
      />,
    );

    fireEvent.press(screen.getByLabelText('operator--'));
    fireEvent.press(screen.getByLabelText('确定'));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
