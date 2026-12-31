import { fireEvent, render, screen } from '@testing-library/react-native';

import { WalletChipsRow } from './WalletChipsRow';

describe('WalletChipsRow', () => {
  it('渲染固定 5 个钱包按钮，点选回调目标桶', () => {
    const onChange = jest.fn();
    render(<WalletChipsRow label="钱包" value={null} onChange={onChange} />);

    expect(screen.getByLabelText('支付宝')).toBeTruthy();
    expect(screen.getByLabelText('微信')).toBeTruthy();
    expect(screen.getByLabelText('信用卡')).toBeTruthy();
    expect(screen.getByLabelText('储蓄卡')).toBeTruthy();
    expect(screen.getByLabelText('现金')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('支付宝'));
    expect(onChange).toHaveBeenCalledWith('alipay');
  });

  it('allowClear 时再次点击已选中的桶回调 null', () => {
    const onChange = jest.fn();
    render(<WalletChipsRow label="钱包" value="wechat" onChange={onChange} />);

    expect(screen.getByLabelText('微信').props.accessibilityState).toEqual(
      expect.objectContaining({ selected: true }),
    );
    fireEvent.press(screen.getByLabelText('微信'));
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it('allowClear=false 或 exclude 指定桶时不回调对应项', () => {
    const onChange = jest.fn();
    render(
      <WalletChipsRow label="转入钱包" value="alipay" onChange={onChange} allowClear={false} exclude="credit" />,
    );
    fireEvent.press(screen.getByLabelText('支付宝'));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByLabelText('信用卡').props.accessibilityState).toEqual(
      expect.objectContaining({ selected: false, disabled: true }),
    );
    fireEvent.press(screen.getByLabelText('信用卡'));
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.press(screen.getByLabelText('微信'));
    expect(onChange).toHaveBeenCalledWith('wechat');
  });
});
