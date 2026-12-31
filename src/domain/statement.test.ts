import type { Transaction } from '@/types/domain';

import { dominantCurrency } from './currency';
import {
  breakdown,
  breakdownWithOther,
  distribution,
  distributionWithOther,
  groupByDay,
  monthSummary,
  scopeToCurrency,
  trendByDay,
  trendInRange,
} from './statement';

const tx = (partial: Partial<Transaction> & { id: string }): Transaction => ({
  ledgerId: 'l1',
  categoryId: 'c1',
  entryType: 'normal', walletId: null, toWalletId: null,
  kind: 'expense',
  amount: 100,
  currency: 'CNY',
  tagNames: [],
  note: '',
  attributes: { reimbursement: false },
  images: [],
  occurredAt: new Date(2024, 4, 20, 12, 0).toISOString(),
  createdBy: 'u1',
  ...partial,
});

const names: Record<string, string> = {
  c1: '餐饮',
  c2: '交通',
  c3: '购物',
  c4: '居住',
  c5: '娱乐',
  c6: '医疗',
};

const categoryNameOf = (id: string) => names[id] ?? '未知';

describe('monthSummary', () => {
  it('汇总支出收入与结余', () => {
    const summary = monthSummary([
      tx({ id: '1', kind: 'expense', amount: 2368 }),
      tx({ id: '2', kind: 'income', amount: 380000 }),
      tx({ id: '3', kind: 'expense', amount: 232 }),
    ]);
    expect(summary).toEqual({ expense: 2600, income: 380000, balance: 377400 });
  });

  it('空数据', () => {
    expect(monthSummary([])).toEqual({ expense: 0, income: 0, balance: 0 });
  });

  it('不跨币种相加：默认只汇总主币种', () => {
    const list = [
      tx({ id: '1', amount: 1000 }),
      tx({ id: '2', amount: 200 }),
      tx({ id: '3', amount: 9999, currency: 'USD', kind: 'income' }),
    ];
    expect(monthSummary(list)).toEqual({ expense: 1200, income: 0, balance: -1200 });
    expect(monthSummary(list, 'USD')).toEqual({ expense: 0, income: 9999, balance: 9999 });
  });

  it('已报销的支出不计入总消费与结余', () => {
    const list = [
      tx({ id: '1', amount: 1000 }),
      tx({ id: '2', amount: 5000, attributes: { reimbursement: true, reimbursed: true } }),
      tx({ id: '3', amount: 200, attributes: { reimbursement: true } }),
    ];
    // 5000 已报销被剔除，200 只是「可报销」仍计入
    expect(monthSummary(list)).toEqual({ expense: 1200, income: 0, balance: -1200 });
  });

  it('已报销的收入不参与剔除：只有支出会因报销而移出统计', () => {
    const list = [
      tx({ id: '1', kind: 'income', amount: 3000, attributes: { reimbursement: true, reimbursed: true } }),
    ];
    expect(monthSummary(list)).toEqual({ expense: 0, income: 3000, balance: 3000 });
  });
});

describe('scopeToCurrency', () => {
  it('按币种过滤，不传时取主币种', () => {
    const list = [tx({ id: '1' }), tx({ id: '2', currency: 'EUR' })];
    expect(scopeToCurrency(list, 'EUR').map((item) => item.id)).toEqual(['2']);
    expect(scopeToCurrency(list).map((item) => item.id)).toEqual(['1']);
    expect(dominantCurrency(list)).toBe('CNY');
  });
});

describe('groupByDay', () => {
  it('按天分组且最新在前，组内含小计', () => {
    const groups = groupByDay([
      tx({ id: '1', occurredAt: new Date(2024, 4, 20, 8).toISOString(), amount: 100 }),
      tx({ id: '2', occurredAt: new Date(2024, 4, 20, 9).toISOString(), amount: 200 }),
      tx({ id: '3', occurredAt: new Date(2024, 4, 19, 9).toISOString(), amount: 500 }),
    ]);
    expect(groups.map((g) => g.key)).toEqual(['2024-05-20', '2024-05-19']);
    expect(groups[0].transactions).toHaveLength(2);
    expect(groups[0].expense).toBe(300);
    expect(groups[1].expense).toBe(500);
    expect(groups[0].label).toBe('5月20日 周一');
    expect(groups[0].currency).toBe('CNY');
  });

  it('组内汇总只统计当天主币种，明细仍保留全部流水', () => {
    const groups = groupByDay([
      tx({ id: '1', occurredAt: new Date(2024, 4, 20, 8).toISOString(), amount: 100 }),
      tx({
        id: '2',
        occurredAt: new Date(2024, 4, 20, 9).toISOString(),
        amount: 9999,
        currency: 'USD',
      }),
      tx({ id: '3', occurredAt: new Date(2024, 4, 20, 10).toISOString(), amount: 50, currency: 'USD' }),
    ]);

    expect(groups[0].currency).toBe('USD');
    expect(groups[0].transactions).toHaveLength(3);
    expect(groups[0].expense).toBe(10049);
  });

  it('笔数统计当天全部流水,不受币种汇总口径影响', () => {
    const groups = groupByDay([
      tx({ id: '1', occurredAt: new Date(2024, 4, 20, 8).toISOString(), amount: 100 }),
      tx({ id: '2', occurredAt: new Date(2024, 4, 20, 9).toISOString(), amount: 9999, currency: 'USD' }),
      tx({ id: '3', occurredAt: new Date(2024, 4, 19, 9).toISOString(), amount: 500 }),
    ]);

    expect(groups[0].count).toBe(2);
    expect(groups[1].count).toBe(1);
  });

  it('当天小计剔除已报销支出，笔数仍统计全部流水', () => {
    const groups = groupByDay([
      tx({ id: '1', occurredAt: new Date(2024, 4, 20, 8).toISOString(), amount: 100 }),
      tx({
        id: '2',
        occurredAt: new Date(2024, 4, 20, 9).toISOString(),
        amount: 5000,
        attributes: { reimbursement: true, reimbursed: true },
      }),
    ]);

    expect(groups[0].expense).toBe(100);
    expect(groups[0].count).toBe(2);
    expect(groups[0].transactions).toHaveLength(2);
  });

  it('空数据返回空数组', () => {
    expect(groupByDay([])).toEqual([]);
  });
});

describe('breakdown', () => {
  const list = [
    tx({ id: '1', categoryId: 'c1', amount: 3500 }),
    tx({ id: '2', categoryId: 'c2', amount: 2000 }),
    tx({ id: '3', categoryId: 'c1', amount: 1500 }),
    tx({ id: '4', kind: 'income', amount: 9999 }),
  ];

  it('按分类降序并计算占比，只统计指定类型', () => {
    const items = breakdown(list, 'expense', categoryNameOf);
    expect(items).toEqual([
      { categoryId: 'c1', name: '餐饮', amount: 5000, ratio: 5000 / 7000 },
      { categoryId: 'c2', name: '交通', amount: 2000, ratio: 2000 / 7000 },
    ]);
  });

  it('无数据时 ratio 为 0', () => {
    expect(breakdown([], 'expense', categoryNameOf)).toEqual([]);
  });
});

describe('breakdownWithOther', () => {
  const list = [
    tx({ id: '1', categoryId: 'c1', amount: 3500 }),
    tx({ id: '2', categoryId: 'c2', amount: 2000 }),
    tx({ id: '3', categoryId: 'c3', amount: 800 }),
    tx({ id: '4', categoryId: 'c4', amount: 600 }),
    tx({ id: '5', categoryId: 'c5', amount: 400 }),
    tx({ id: '6', categoryId: 'c6', amount: 200 }),
  ];

  it('Top N 之外合并为其他', () => {
    const items = breakdownWithOther(list, 'expense', categoryNameOf, 5);
    expect(items).toHaveLength(6);
    expect(items[5]).toEqual({ categoryId: 'other', name: '其他', amount: 200, ratio: 200 / 7500 });
  });

  it('不超过 Top N 时不合并', () => {
    expect(breakdownWithOther(list.slice(0, 3), 'expense', categoryNameOf, 5)).toHaveLength(3);
  });
});

describe('trendByDay', () => {
  it('整月每天一个点，缺失天为 0', () => {
    const points = trendByDay(
      [tx({ id: '1', occurredAt: new Date(2024, 4, 2, 8).toISOString(), amount: 100 })],
      { year: 2024, month: 5 },
    );
    expect(points).toHaveLength(31);
    expect(points[0]).toEqual({ day: 1, expense: 0, income: 0 });
    expect(points[1]).toEqual({ day: 2, expense: 100, income: 0 });
  });

  it('只统计指定币种，不把不同币种加在一起', () => {
    const list = [
      tx({ id: '1', occurredAt: new Date(2024, 4, 2, 8).toISOString(), amount: 100 }),
      tx({
        id: '2',
        occurredAt: new Date(2024, 4, 2, 9).toISOString(),
        amount: 500,
        currency: 'USD',
      }),
    ];
    const month = { year: 2024, month: 5 };

    expect(trendByDay(list, month, 'CNY')[1]).toEqual({ day: 2, expense: 100, income: 0 });
    expect(trendByDay(list, month, 'USD')[1]).toEqual({ day: 2, expense: 500, income: 0 });
  });
});

describe('distribution / distributionWithOther', () => {
  const list = [
    tx({ id: '1', categoryId: 'c1', amount: 3500 }),
    tx({ id: '2', categoryId: 'c2', amount: 2000 }),
    tx({ id: '3', categoryId: 'c1', amount: 1500 }),
    tx({ id: '4', kind: 'income', categoryId: 'c1', amount: 9999 }),
  ];

  it('按分类统计金额、笔数与占比', () => {
    expect(distribution(list, 'expense', categoryNameOf)).toEqual([
      { categoryId: 'c1', name: '餐饮', amount: 5000, count: 2, ratio: 5000 / 7000 },
      { categoryId: 'c2', name: '交通', amount: 2000, count: 1, ratio: 2000 / 7000 },
    ]);
  });

  it('all 合并收支两侧', () => {
    const items = distribution(list, 'all', categoryNameOf);
    expect(items[0]).toEqual({
      categoryId: 'c1',
      name: '餐饮',
      amount: 14999,
      count: 3,
      ratio: 14999 / 16999,
    });
  });

  it('其它分类合并时保留金额与笔数', () => {
    const many = Array.from({ length: 4 }, (_, index) =>
      tx({
        id: `m${index}`,
        categoryId: `cx${index}`,
        amount: 1000 - index * 100,
      }),
    );
    const items = distributionWithOther(many, 'expense', (id) => id, 2);
    expect(items).toHaveLength(3);
    expect(items[2]).toMatchObject({ categoryId: 'other', amount: 1500, count: 2 });
  });
});

describe('trendInRange', () => {
  it('62 天内按自然日聚合，缺失日补 0', () => {
    const start = new Date(2024, 4, 1, 0, 0, 0, 0).toISOString();
    const end = new Date(2024, 4, 4, 0, 0, 0, 0).toISOString();
    const points = trendInRange(
      [
        tx({ id: '1', occurredAt: new Date(2024, 4, 2, 8).toISOString(), amount: 100 }),
        tx({ id: '2', occurredAt: new Date(2024, 4, 2, 9).toISOString(), kind: 'income', amount: 300 }),
      ],
      start,
      end,
    );
    expect(points).toHaveLength(3);
    expect(points[0]).toMatchObject({ key: '2024-05-01', expense: 0, income: 0, balance: 0 });
    expect(points[1]).toMatchObject({ key: '2024-05-02', expense: 100, income: 300, balance: 200 });
    expect(points[2]).toMatchObject({ key: '2024-05-03', expense: 0, income: 0, balance: 0 });
  });

  it('超过 62 天按自然月聚合', () => {
    const start = new Date(2024, 0, 1, 0, 0, 0, 0).toISOString();
    const end = new Date(2024, 3, 1, 0, 0, 0, 0).toISOString();
    const points = trendInRange(
      [tx({ id: '1', occurredAt: new Date(2024, 2, 15, 12).toISOString(), amount: 500 })],
      start,
      end,
    );
    expect(points.map((point) => point.key)).toEqual(['2024-01', '2024-02', '2024-03']);
    expect(points[2]).toMatchObject({ expense: 500, income: 0, balance: -500 });
  });

  it('只统计指定币种', () => {
    const start = new Date(2024, 4, 1, 0, 0, 0, 0).toISOString();
    const end = new Date(2024, 4, 4, 0, 0, 0, 0).toISOString();
    const points = trendInRange(
      [
        tx({ id: '1', occurredAt: new Date(2024, 4, 2, 8).toISOString(), amount: 100 }),
        tx({
          id: '2',
          occurredAt: new Date(2024, 4, 2, 9).toISOString(),
          amount: 500,
          currency: 'USD',
        }),
      ],
      start,
      end,
      'CNY',
    );
    expect(points[1]?.expense).toBe(100);
  });
});

describe('转账与余额校准不计入收支统计', () => {
  const mixed = [
    tx({ id: 'e', kind: 'expense', amount: 1000, categoryId: 'c1' }),
    tx({ id: 'i', kind: 'income', amount: 5000, categoryId: 'c2' }),
    tx({ id: 'tr', entryType: 'transfer', categoryId: null, walletId: 'debit', toWalletId: 'credit', kind: 'expense', amount: 2000 }),
    tx({ id: 'adj', entryType: 'adjustment', categoryId: null, walletId: 'cash', kind: 'income', amount: 3000 }),
  ];

  it('monthSummary / trendByDay / trendInRange 只汇总 normal 流水', () => {
    expect(monthSummary(mixed, 'CNY')).toEqual({ expense: 1000, income: 5000, balance: 4000 });
    const trend = trendByDay(mixed, { year: 2024, month: 5 }, 'CNY');
    const sumExpense = trend.reduce((s, p) => s + p.expense, 0);
    const sumIncome = trend.reduce((s, p) => s + p.income, 0);
    expect(sumExpense).toBe(1000);
    expect(sumIncome).toBe(5000);
    const range = trendInRange(mixed, '2024-05-01T00:00:00.000Z', '2024-06-01T00:00:00.000Z', 'CNY');
    expect(range.reduce((s, p) => s + p.expense, 0)).toBe(1000);
    expect(range.reduce((s, p) => s + p.income, 0)).toBe(5000);
  });

  it('groupByDay 小计与 breakdown / distribution 不含转账与校准', () => {
    const groups = groupByDay(mixed);
    expect(groups).toHaveLength(1);
    expect(groups[0].expense).toBe(1000);
    expect(groups[0].income).toBe(5000);
    expect(breakdown(mixed, 'expense', categoryNameOf)).toHaveLength(1);
    expect(breakdown(mixed, 'expense', categoryNameOf)[0].amount).toBe(1000);
    expect(distribution(mixed, 'all', categoryNameOf)).toHaveLength(2);
  });
});
