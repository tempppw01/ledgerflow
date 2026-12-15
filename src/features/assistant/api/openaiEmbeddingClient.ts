import { ENV } from '../../../shared/config/env';

interface EmbeddingResponse {
  data?: Array<{ embedding?: number[] }>;
}

function normalizeBaseUrl(baseUrl?: string) {
  const raw = (baseUrl || ENV.aiBaseUrl).trim();
  if (!raw) throw new Error('AI 服务地址不能为空');

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('AI 服务地址格式无效，请使用完整 URL（如 https://api.example.com/v1）');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('AI 服务地址仅支持 HTTP/HTTPS 协议');
  }

  return parsed.toString().replace(/\/$/, '');
}

function buildHeaders(url: string, apiKey?: string) {
  const token = apiKey?.trim();
  if (new URL(url).hostname === 'api.jina.ai' && !token) throw new Error('请配置 Jina API Key');
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  };
}

export async function fetchEmbeddings(input: {
  baseUrl?: string;
  apiKey?: string;
  model: string;
  inputs: string[];
  query?: boolean;
  signal?: AbortSignal;
}): Promise<number[][]> {
  const response = await fetch(`${normalizeBaseUrl(input.baseUrl)}/embeddings`, {
    method: 'POST',
    headers: buildHeaders(normalizeBaseUrl(input.baseUrl), input.apiKey),
    signal: input.signal,
    body: JSON.stringify({
      model: input.model,
      input: input.inputs,
      ...(input.model.startsWith('jina-embeddings-v5-')
        ? { task: input.query ? 'retrieval.query' : 'retrieval.passage', embedding_type: 'float' }
        : {})
    })
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(
      `嵌入请求失败（HTTP ${response.status}）${detail ? `: ${detail.slice(0, 120)}` : ''}`
    );
  }

  const payload = (await response.json()) as EmbeddingResponse;
  const vectors = (payload.data || []).map((item) => item.embedding || []);
  return vectors;
}

export async function fetchRerank(input: {
  baseUrl: string;
  apiKey: string;
  model: string;
  query: string;
  documents: string[];
  topN: number;
  signal?: AbortSignal;
}) {
  const url = normalizeBaseUrl(input.baseUrl);
  const limit = Math.min(input.topN, input.documents.length);
  const timeout = AbortSignal.timeout(15000);
  const response = await fetch(url + '/rerank', {
    method: 'POST',
    headers: buildHeaders(url, input.apiKey),
    signal: input.signal ? AbortSignal.any([timeout, input.signal]) : timeout,
    body: JSON.stringify({
      model: input.model,
      query: input.query,
      documents: input.documents,
      top_n: limit,
      return_documents: false
    })
  });
  if (!response.ok) throw new Error('Rerank HTTP ' + response.status);
  const { results } = (await response.json()) as {
    results: { index: number; relevance_score: number }[];
  };
  if (
    !Array.isArray(results) ||
    results.length !== limit ||
    new Set(results.map((row) => row.index)).size !== limit ||
    results.some(
      (row) =>
        !Number.isInteger(row.index) ||
        row.index < 0 ||
        row.index >= input.documents.length ||
        !Number.isFinite(row.relevance_score)
    )
  )
    throw new Error('Invalid rerank response');
  return results;
}
