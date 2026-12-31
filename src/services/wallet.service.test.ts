import { supabase } from '@/lib/supabase';
import { createQueryChain, createRealtimeChannel, queryError } from '@/test/supabase-mock';

import { subscribeUserWallets, walletService } from './wallet.service';

const fromMock = supabase.from as unknown as jest.Mock;
const channelMock = supabase.channel as unknown as jest.Mock;
const removeChannelMock = supabase.removeChannel as unknown as jest.Mock;

const row = {
  owner_id: 'u1',
  kind: 'credit',
  initial_balance: '-300000',
  initial_at: '2026-12-20T00:00:00.000Z',
};

describe('walletService', () => {
  afterEach(() => {
    fromMock.mockReset();
    channelMock.mockReset();
    removeChannelMock.mockClear();
  });

  it('listMine 按 owner_id 过滤并转换期初金额（含负数欠款）', async () => {
    const chain = createQueryChain({ data: [row], error: null });
    fromMock.mockReturnValue(chain);
    const wallets = await walletService.listMine('u1');
    expect(fromMock).toHaveBeenCalledWith('user_wallets');
    expect(chain.eq).toHaveBeenCalledWith('owner_id', 'u1');
    expect(wallets).toEqual([
      { kind: 'credit', initialBalance: -300000, initialAt: '2026-12-20T00:00:00.000Z' },
    ]);
  });

  it('listMine 查询失败抛出中文错误文案', async () => {
    fromMock.mockReturnValue(createQueryChain(queryError('boom')));
    await expect(walletService.listMine('u1')).rejects.toThrow('钱包配置加载失败');
  });

  it('upsertInitial 以 (owner_id, kind) 冲突键 upsert 期初余额与时间点', async () => {
    const chain = createQueryChain({ data: null, error: null });
    fromMock.mockReturnValue(chain);
    await walletService.upsertInitial('u1', {
      kind: 'alipay',
      initialBalance: 123456,
      initialAt: '2026-12-20T01:00:00.000Z',
    });
    expect(chain.upsert).toHaveBeenCalledWith(
      {
        owner_id: 'u1',
        kind: 'alipay',
        initial_balance: 123456,
        initial_at: '2026-12-20T01:00:00.000Z',
      },
      { onConflict: 'owner_id,kind' },
    );
  });

  it('upsertInitial 失败抛出中文错误文案', async () => {
    fromMock.mockReturnValue(createQueryChain(queryError('boom')));
    await expect(
      walletService.upsertInitial('u1', {
        kind: 'cash',
        initialBalance: 100,
        initialAt: '2026-12-20T01:00:00.000Z',
      }),
    ).rejects.toThrow('期初余额保存失败');
  });
});

describe('subscribeUserWallets', () => {
  afterEach(() => {
    channelMock.mockReset();
    removeChannelMock.mockClear();
  });

  it('按 owner_id 订阅并回调映射后的钱包配置，topic 递增唯一', () => {
    const channelA = createRealtimeChannel();
    const channelB = createRealtimeChannel();
    channelMock.mockReturnValueOnce(channelA).mockReturnValueOnce(channelB);

    const onUpsert = jest.fn();
    const cleanupA = subscribeUserWallets('u1', { onUpsert });
    subscribeUserWallets('u1', { onUpsert });

    expect(channelA.on).toHaveBeenCalledWith(
      'postgres_changes',
      expect.objectContaining({ table: 'user_wallets', filter: 'owner_id=eq.u1' }),
      expect.any(Function),
    );
    expect(channelMock.mock.calls[0][0]).not.toBe(channelMock.mock.calls[1][0]);

    const handler = channelA.on.mock.calls[0][2];
    handler({ eventType: 'UPDATE', new: row });
    expect(onUpsert).toHaveBeenCalledWith({
      kind: 'credit',
      initialBalance: -300000,
      initialAt: '2026-12-20T00:00:00.000Z',
    });

    cleanupA();
    expect(removeChannelMock).toHaveBeenCalledWith(channelA);
  });
});
