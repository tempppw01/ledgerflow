import { afterEach, expect, it, vi } from 'vitest';
import {
  JINA_URL,
  JINA_EMBED,
  JINA_RERANK,
  chatPresets,
  resolveEmbeddingChannel
} from '../../../shared/config/aiModels';
import { fetchEmbeddings } from './openaiEmbeddingClient';
import { buildSemanticRecallContext } from '../workbench/semanticRecall';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('keeps provider IDs separate', () => {
  expect(chatPresets('https://api.openai.com/v1/')[0]).toBe('gpt-6.3-astra');
  expect(chatPresets('https://openrouter.ai/api/v1')[0]).toBe('deepseek/deepseek-v4.1-flash-1214');
});

it('does not send a main key or documents to unconfigured Jina', async () => {
  const request = vi.fn();
  vi.stubGlobal('fetch', request);
  const channel = resolveEmbeddingChannel({ baseUrl: 'https://example.org', apiKey: 'main' }, '', {
    enabled: true,
    baseUrl: JINA_URL,
    model: JINA_EMBED,
    apiKey: ''
  });
  await expect(fetchEmbeddings({ ...channel, inputs: ['sample'] })).rejects.toThrow('Jina');
  expect(request).not.toHaveBeenCalled();
});

it.each([true, false])(
  'maps reranked transactions and retains vector order on invalid results: %s',
  async (valid) => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ data: [{ embedding: [1, 0] }, { embedding: [1, 0.5] }] })
      )
      .mockResolvedValueOnce(Response.json({ data: [{ embedding: [1, 0] }] }))
      .mockResolvedValueOnce(
        Response.json({
          results: [
            { index: valid ? 1 : 9, relevance_score: 0.9 },
            { index: 0, relevance_score: 0.1 }
          ]
        })
      );
    vi.stubGlobal('fetch', request);
    const result = await buildSemanticRecallContext({
      baseUrl: JINA_URL,
      apiKey: 'test',
      model: JINA_EMBED,
      rerankModel: JINA_RERANK,
      question: 'coffee',
      accounts: [],
      categories: [],
      transactions: ['a', 'b'].map((id) => ({
        id,
        date: '2026-01-01',
        note: id,
        type: 'expense' as const,
        amount: 1,
        categoryId: 'c',
        accountId: 'a',
        tags: []
      }))
    });
    expect(request.mock.calls.map(([url]) => url)).toEqual([
      JINA_URL + '/embeddings',
      JINA_URL + '/embeddings',
      JINA_URL + '/rerank'
    ]);
    const bodies = request.mock.calls.map(([, init]) => JSON.parse(init.body));
    expect(bodies[0].task).toBe('retrieval.passage');
    expect(bodies[1].task).toBe('retrieval.query');
    expect(bodies[2]).toMatchObject({
      model: JINA_RERANK,
      top_n: 2,
      query: 'coffee',
      return_documents: false
    });
    expect(result?.hits.map((h) => h.id)).toEqual(valid ? ['b', 'a'] : ['a', 'b']);
  }
);
