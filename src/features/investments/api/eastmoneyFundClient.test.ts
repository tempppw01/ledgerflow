import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchEastmoneyFundSnapshot,
  fetchEastmoneyHoldingStockQuotes
} from './eastmoneyFundClient';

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
    vi.restoreAllMocks();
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

  it('同一基金代码的并发快照请求共享一次加载,完成后可以刷新', async () => {
    const appendSpy = vi.spyOn(document.head, 'appendChild').mockImplementation((node) => {
      const script = node as HTMLScriptElement;
      if (script.tagName === 'SCRIPT') {
        queueMicrotask(() => script.onload?.(new Event('load')));
      }
      return node;
    });
    const globals = window as unknown as Record<string, unknown>;
    delete globals.stockCodesNew;
    delete globals.fS_name;
    let realtimeCalls = 0;
    let holdingsCalls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/fund-realtime')) {
        realtimeCalls += 1;
        return jsonResponse({
          data: { fundcode: '000001', name: '华夏成长', dwjz: '1.2345', jzrq: '2027-01-01' }
        });
      }
      if (url.includes('fundf10.eastmoney.com')) {
        holdingsCalls += 1;
        return { ok: true, text: async () => '' } as Response;
      }
      if (url.includes('/stock-quotes')) {
        return jsonResponse({ data: { quotes: [] } });
      }
      return jsonResponse({});
    });
    vi.stubGlobal('fetch', fetchMock);

    const [first, second] = await Promise.all([
      fetchEastmoneyFundSnapshot('000001'),
      fetchEastmoneyFundSnapshot(' 000001 ')
    ]);
    expect(first.code).toBe('000001');
    expect(first.name).toBe('华夏成长');
    expect(second).toEqual(first);
    expect(realtimeCalls).toBe(1);
    expect(holdingsCalls).toBe(1);
    expect(appendSpy).toHaveBeenCalled();

    await fetchEastmoneyFundSnapshot('000001');
    expect(realtimeCalls).toBe(2);
    expect(holdingsCalls).toBe(2);
  });
});
