import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchEastmoneyHoldingStockQuotes } from './eastmoneyFundClient';

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    json: async () => body
  } as Response;
}

const quotePayload = {
  data: {
    quotes: [
      {
        secId: '1.600519',
        code: '600519',
        name: '贵州茅台',
        price: 100,
        changePercent: 1
      }
    ]
  }
};

describe('fetchEastmoneyHoldingStockQuotes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('同一组 secid 的并发请求共享一次网络请求,完成后可再次请求', async () => {
    let resolveFirst: (value: Response) => void = () => undefined;
    const firstResponse = new Promise<Response>((resolve) => {
      resolveFirst = resolve;
    });
    const fetchMock = vi
      .fn()
      .mockReturnValueOnce(firstResponse)
      .mockResolvedValueOnce(jsonResponse(quotePayload));
    vi.stubGlobal('fetch', fetchMock);

    const first = fetchEastmoneyHoldingStockQuotes(['1.600519', '0.000001', 'bad']);
    const second = fetchEastmoneyHoldingStockQuotes([' 1.600519 ', '0.000001', '1.600519']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('secids=1.600519%2C0.000001');

    resolveFirst(jsonResponse(quotePayload));
    const [firstResult, secondResult] = await Promise.all([first, second]);
    expect(firstResult).toHaveLength(1);
    expect(secondResult).toEqual(firstResult);
    expect(firstResult[0]).toMatchObject({ code: '600519', price: 100, name: '贵州茅台' });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await fetchEastmoneyHoldingStockQuotes(['1.600519', '0.000001']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('无有效 secid 时直接返回空数组,不发请求', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchEastmoneyHoldingStockQuotes(['bad', '', '  '])).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('请求失败后会清理在途状态,下一次调用可以重试', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false } as Response)
      .mockResolvedValueOnce(jsonResponse(quotePayload));
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchEastmoneyHoldingStockQuotes(['1.600519'])).rejects.toThrow();
    await expect(fetchEastmoneyHoldingStockQuotes(['1.600519'])).resolves.toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
