import {
  evaluateAmountExpression,
  formatEvaluatedAmount,
  pressAmountKey,
} from './amount-input';

describe('pressAmountKey', () => {
  it('空串输入数字', () => {
    expect(pressAmountKey('', '5')).toBe('5');
  });

  it('前导 0 被替换', () => {
    expect(pressAmountKey('0', '5')).toBe('5');
    expect(pressAmountKey('0', '0')).toBe('0');
  });

  it('整数位连续输入', () => {
    expect(pressAmountKey('12', '3')).toBe('123');
  });

  it('整数位达到 9 位后不再增长', () => {
    const nine = '123456789';
    expect(pressAmountKey(nine, '1')).toBe(nine);
  });

  it('小数点：空串补 0，已含小数点忽略', () => {
    expect(pressAmountKey('', '.')).toBe('0.');
    expect(pressAmountKey('12', '.')).toBe('12.');
    expect(pressAmountKey('12.', '.')).toBe('12.');
  });

  it('小数位最多 2 位', () => {
    expect(pressAmountKey('12.5', '3')).toBe('12.53');
    expect(pressAmountKey('12.53', '1')).toBe('12.53');
  });

  it('退格：逐位删除，空串安全', () => {
    expect(pressAmountKey('12.5', 'backspace')).toBe('12.');
    expect(pressAmountKey('12.', 'backspace')).toBe('12');
    expect(pressAmountKey('', 'backspace')).toBe('');
  });

  it('运算符连接下一个操作数，并独立套用金额规则', () => {
    expect(pressAmountKey('12', '+')).toBe('12+');
    expect(pressAmountKey('12+', '5')).toBe('12+5');
    expect(pressAmountKey('12+', '.')).toBe('12+0.');
    expect(pressAmountKey('12+0.', '5')).toBe('12+0.5');
    expect(pressAmountKey('12+5', '×')).toBe('12+5×');
  });

  it('连续或空表达式上的运算符被归一化/拒绝', () => {
    expect(pressAmountKey('', '+')).toBe('');
    expect(pressAmountKey('12+', '-')).toBe('12-');
    expect(pressAmountKey('12.', '÷')).toBe('12÷');
    expect(pressAmountKey('12+', '+')).toBe('12+');
  });

  it('表达式长度达到上限后不再增长（退格除外）', () => {
    const full = '1'.repeat(40);
    expect(pressAmountKey(full, '2')).toBe(full);
    expect(pressAmountKey(full, 'backspace')).toHaveLength(39);
  });
});

describe('evaluateAmountExpression', () => {
  it('单笔金额原样求值到两位小数', () => {
    expect(evaluateAmountExpression('12.5')).toBe('12.50');
    expect(evaluateAmountExpression('0.05')).toBe('0.05');
    expect(evaluateAmountExpression('12.')).toBe('12.00');
  });

  it('支持加减乘除并遵守先乘除后加减', () => {
    expect(evaluateAmountExpression('12+5')).toBe('17.00');
    expect(evaluateAmountExpression('12+5×2')).toBe('22.00');
    expect(evaluateAmountExpression('20-5×2')).toBe('10.00');
    expect(evaluateAmountExpression('10÷4')).toBe('2.50');
  });

  it('除法结果四舍五入到分', () => {
    expect(evaluateAmountExpression('10÷3')).toBe('3.33');
  });

  it('拒绝空表达式、连续运算符、除零与非法字符', () => {
    expect(evaluateAmountExpression('')).toBeNull();
    expect(evaluateAmountExpression('12+')).toBeNull();
    expect(evaluateAmountExpression('12++5')).toBeNull();
    expect(evaluateAmountExpression('10÷0')).toBeNull();
    expect(evaluateAmountExpression('abc')).toBeNull();
  });

  it('超出金额范围返回空，负数结果保留给提交层校验', () => {
    expect(evaluateAmountExpression('999999999+1')).toBeNull();
    expect(evaluateAmountExpression('5-10')).toBe('-5.00');
  });
});

describe('formatEvaluatedAmount', () => {
  it('去掉尾随 0，同时保留非零小数位', () => {
    expect(formatEvaluatedAmount('49.00')).toBe('49');
    expect(formatEvaluatedAmount('12.50')).toBe('12.5');
    expect(formatEvaluatedAmount('0.05')).toBe('0.05');
    expect(formatEvaluatedAmount('0.00')).toBe('0');
    expect(formatEvaluatedAmount('100')).toBe('100');
  });
});

describe('allowNegative 前导负号支持', () => {
  it('默认不支持负数（记一笔页行为不变）', () => {
    expect(pressAmountKey('', '-')).toBe('');
  });

  it('allowNegative 时允许前导负号、-0 被数字替换、单负号不被其他运算符替换', () => {
    expect(pressAmountKey('', '-', { allowNegative: true })).toBe('-');
    expect(pressAmountKey('-', '3', { allowNegative: true })).toBe('-3');
    expect(pressAmountKey('-0', '5', { allowNegative: true })).toBe('-5');
    expect(pressAmountKey('-', '+', { allowNegative: true })).toBe('-');
    expect(pressAmountKey('-', '-', { allowNegative: true })).toBe('-');
    expect(pressAmountKey('-12', '+', { allowNegative: true })).toBe('-12+');
    expect(pressAmountKey('-', 'backspace', { allowNegative: true })).toBe('');
  });

  it('evaluateAmountExpression 支持前导负号且按标准优先级求值', () => {
    expect(evaluateAmountExpression('-3000')).toBe('-3000.00');
    expect(evaluateAmountExpression('-1000+200')).toBe('-800.00');
    expect(evaluateAmountExpression('-1000-200')).toBe('-1200.00');
    expect(evaluateAmountExpression('-1000×2')).toBe('-2000.00');
    expect(evaluateAmountExpression('-')).toBeNull();
    expect(evaluateAmountExpression('--100')).toBeNull();
  });
});
