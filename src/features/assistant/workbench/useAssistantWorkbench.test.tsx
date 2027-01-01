import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Account } from '../../../entities/account/types';
import type { Category } from '../../../entities/category/types';
import type { TransactionItem } from '../../../entities/transaction/types';
import type { AddTransactionAction } from '../../../shared/store/useFinanceStore';
import { useAiSettings } from '../../../shared/store/useAiSettings';
import { useGlobalMemoryStore } from '../../../shared/store/useGlobalMemoryStore';
import type { DraftBillEntry } from './workbenchTypes';
import { useAssistantWorkbench } from './useAssistantWorkbench';

const categories: Category[] = [{ id: 'cat-food', name: '餐饮', kind: 'expense' }];
const accounts: Account[] = [
  {
    id: 'acc-cash',
    name: '现金',
    type: 'cash',
    initialBalance: 1000,
    balance: 1000
  }
];
const existingTransaction: TransactionItem = {
  id: 'tx-existing',
  type: 'expense',
  categoryId: 'cat-food',
  accountId: 'acc-cash',
  amount: 100,
  date: '2026-11-01T12:00:00.000Z',
  note: '原账单',
  tags: [],
  source: 'ai',
  status: 'completed',
  updatedAt: '2026-11-01T12:00:00.000Z'
};

function createEntry(overrides: Partial<DraftBillEntry> = {}): DraftBillEntry {
  return {
    id: 'entry-1',
    selected: true,
    type: 'expense',
    amount: 120,
    date: '2026-11-01T12:00:00.000Z',
    note: '午餐',
    category: '餐饮',
    account: '现金',
    tags: ['AI识别'],
    issues: [],
    ...overrides
  };
}

describe('useAssistantWorkbench 批量保存', () => {
  it('将覆盖和新增合并为一次批量写入,成功后移除已保存条目', () => {
    const addTransaction = vi.fn(() => ({
      addedIds: ['tx-new'],
      updatedIds: ['tx-existing']
    }));
    const updateTransaction = vi.fn();
    const { result } = renderHook(() =>
      useAssistantWorkbench({
        baseUrl: '',
        apiKey: '',
        model: 'test-model',
        categories,
        accounts,
        transactions: [existingTransaction],
        addCategory: vi.fn(),
        addAccount: vi.fn(),
        addTransaction: addTransaction as unknown as AddTransactionAction,
        updateTransaction,
        removeTransaction: vi.fn(),
        restoreTransaction: vi.fn()
      })
    );

    act(() => {
      result.current.setEntries([
        createEntry({
          id: 'entry-update',
          amount: 150,
          note: '覆盖原账单',
          duplicateTxId: 'tx-existing',
          duplicateReason: 'content'
        }),
        createEntry({
          id: 'entry-add',
          amount: 25,
          note: '新增账单'
        })
      ]);
    });

    let saved = false;
    act(() => {
      saved = result.current.saveSelected({
        overwriteDuplicateEntryIds: ['entry-update']
      });
    });

    expect(saved).toBe(true);
    expect(addTransaction).toHaveBeenCalledTimes(1);
    expect(addTransaction).toHaveBeenCalledWith([
      {
        operation: 'update',
        id: 'tx-existing',
        payload: expect.objectContaining({
          amount: 150,
          note: '覆盖原账单',
          categoryId: 'cat-food',
          accountId: 'acc-cash'
        })
      },
      {
        operation: 'add',
        payload: expect.objectContaining({
          amount: 25,
          note: '新增账单',
          categoryId: 'cat-food',
          accountId: 'acc-cash'
        })
      }
    ]);
    expect(updateTransaction).not.toHaveBeenCalled();
    expect(result.current.entries).toHaveLength(0);
  });

  it('批量写入失败时不清除任何待确认条目,也不报告部分成功', () => {
    const addTransaction = vi.fn(() => {
      throw new Error('模拟批量写入失败');
    });
    const updateTransaction = vi.fn();
    const { result } = renderHook(() =>
      useAssistantWorkbench({
        baseUrl: '',
        apiKey: '',
        model: 'test-model',
        categories,
        accounts,
        transactions: [existingTransaction],
        addCategory: vi.fn(),
        addAccount: vi.fn(),
        addTransaction: addTransaction as unknown as AddTransactionAction,
        updateTransaction,
        removeTransaction: vi.fn(),
        restoreTransaction: vi.fn()
      })
    );

    act(() => {
      result.current.setEntries([
        createEntry({
          id: 'entry-update',
          duplicateTxId: 'tx-existing',
          duplicateReason: 'content'
        }),
        createEntry({
          id: 'entry-add',
          amount: 25,
          note: '新增账单'
        })
      ]);
    });

    let saved = true;
    act(() => {
      saved = result.current.saveSelected({
        overwriteDuplicateEntryIds: ['entry-update']
      });
    });

    expect(saved).toBe(false);
    expect(addTransaction).toHaveBeenCalledTimes(1);
    expect(updateTransaction).not.toHaveBeenCalled();
    expect(result.current.entries).toHaveLength(2);
    expect(result.current.toast).toMatchObject({
      visible: true,
      variant: 'error',
      message: '模拟批量写入失败'
    });
    expect(result.current.toast.message).not.toContain('已保存');
  });
});

function sse(payload: unknown) {
  return `data: ${JSON.stringify(payload)}`;
}

function sseToolCallChunk(id: string, name: string, args: unknown) {
  return sse({
    choices: [
      {
        delta: {
          tool_calls: [
            {
              index: 0,
              id,
              type: 'function',
              function: { name, arguments: JSON.stringify(args) }
            }
          ]
        }
      }
    ]
  });
}

function createSseResponse(lines: string[]) {
  return new Response(lines.join('\n'), {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' }
  });
}

/** 只拦截对话请求,模型列表请求返回空列表,避免影响断言。 */
function mockAgentChatFetch(chatResponses: Array<Response | (() => Response)>) {
  const state = { chatCalls: 0, requestBodies: [] as unknown[] };
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = String(input);
    if (url.includes('/chat/completions')) {
      if (typeof init?.body === 'string') {
        try {
          state.requestBodies.push(JSON.parse(init.body));
        } catch {
          state.requestBodies.push(init.body);
        }
      }
      const next = chatResponses[Math.min(state.chatCalls, chatResponses.length - 1)];
      state.chatCalls += 1;
      return Promise.resolve(typeof next === 'function' ? next() : next);
    }
    // 模型列表、时间戳等旁路请求返回空 JSON,不参与对话断言。
    return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
  });
  return { fetchMock, state };
}

function mockAiSettings() {
  useAiSettings.setState({
    baseUrl: 'https://api.example.com/v1',
    apiKey: 'test-key',
    model: 'test-model',
    enableEmbeddingModel: false,
    enableRerankModel: false
  });
}

describe('useAssistantWorkbench Agent 工具', () => {
  it('无嵌入模型时只记住本轮原文，操作可撤销', async () => {
    mockAiSettings();
    const { fetchMock, state } = mockAgentChatFetch([
      createSseResponse([
        sseToolCallChunk('call_1', 'save_global_memory', { type: 'display_preference' }),
        '',
        'data: [DONE]',
        ''
      ]),
      createSseResponse([
        'data: {"choices":[{"delta":{"content":"已保存"}}]}',
        '',
        'data: [DONE]',
        ''
      ])
    ]);
    const { result } = renderHook(() =>
      useAssistantWorkbench({
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'test-key',
        model: 'test-model',
        categories,
        accounts,
        transactions: [],
        addCategory: vi.fn(),
        addAccount: vi.fn(),
        addTransaction: vi.fn(),
        updateTransaction: vi.fn(),
        removeTransaction: vi.fn(),
        restoreTransaction: vi.fn()
      })
    );
    try {
      await act(async () => {
        await result.current.handleRecognizeWithPrompt(
          '最近对话：记住其他内容\n当前问题：记住：用人民币显示',
          undefined,
          { task: 'chat', agent: true, userQuestion: '记住：用人民币显示' }
        );
      });
      expect(JSON.stringify(state.requestBodies[0])).toContain('save_global_memory');
      expect(useGlobalMemoryStore.getState().memories.map((m) => m.content)).toEqual([
        '用人民币显示'
      ]);
      act(() => {
        result.current.undoAgentAction(result.current.agentActions[0].id);
      });
      expect(useGlobalMemoryStore.getState().memories).toHaveLength(0);
    } finally {
      fetchMock.mockRestore();
    }
  });

  it('同批工具调用不能伪造用户确认,后续用户回合确认后才删除账户', async () => {
    mockAiSettings();
    const removeAccount = vi.fn();
    const removeCategory = vi.fn();
    const { fetchMock, state } = mockAgentChatFetch([
      createSseResponse([
        sse({
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: 'call_delete_account',
                    type: 'function',
                    function: {
                      name: 'delete_account',
                      arguments: JSON.stringify({ name: '现金' })
                    }
                  },
                  {
                    index: 1,
                    id: 'call_delete_transaction',
                    type: 'function',
                    function: {
                      name: 'delete_transaction',
                      arguments: JSON.stringify({ id: 'tx-existing' })
                    }
                  }
                ]
              }
            }
          ]
        }),
        '',
        'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}',
        '',
        'data: [DONE]',
        ''
      ]),
      createSseResponse([
        sseToolCallChunk('call_refused_delete', 'delete_account', {
          name: '现金',
          confirmLinkedTransactions: true
        }),
        '',
        'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}',
        '',
        'data: [DONE]',
        ''
      ]),
      createSseResponse([
        sseToolCallChunk('call_no_confirmation_delete', 'delete_account', {
          name: '现金'
        }),
        '',
        'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}',
        '',
        'data: [DONE]',
        ''
      ]),
      createSseResponse([
        sseToolCallChunk('call_refused_delete', 'delete_account', {
          name: '现金',
          confirmLinkedTransactions: true
        }),
        '',
        'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}',
        '',
        'data: [DONE]',
        ''
      ]),
      createSseResponse([
        sse({
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: 'call_confirmed_delete',
                    type: 'function',
                    function: {
                      name: 'delete_account',
                      arguments: JSON.stringify({
                        name: '现金',
                        confirmLinkedTransactions: true
                      })
                    }
                  },
                  {
                    index: 1,
                    id: 'call_unauthorized_category_delete',
                    type: 'function',
                    function: {
                      name: 'delete_category',
                      arguments: JSON.stringify({ name: '餐饮', confirmImpact: true })
                    }
                  }
                ]
              }
            }
          ]
        }),
        '',
        'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}',
        '',
        'data: [DONE]',
        ''
      ]),
      createSseResponse([
        'data: {"choices":[{"delta":{"content":"已删除现金账户,关联流水仍保留。"}}]}',
        '',
        'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}',
        '',
        'data: [DONE]',
        ''
      ])
    ]);

    const { result } = renderHook(() =>
      useAssistantWorkbench({
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'test-key',
        model: 'test-model',
        categories,
        accounts,
        transactions: [existingTransaction],
        addCategory: vi.fn(),
        addAccount: vi.fn(),
        removeAccount,
        removeCategory,
        addTransaction: vi.fn() as unknown as AddTransactionAction,
        updateTransaction: vi.fn(),
        removeTransaction: vi.fn(),
        restoreTransaction: vi.fn()
      })
    );

    await act(async () => {
      await result.current.handleRecognizeWithPrompt(
        '删除现金账户',
        { imageDataUrls: [], pdfDataUrls: [] },
        { task: 'chat', agent: true }
      );
    });

    expect(state.chatCalls).toBe(1);
    expect(removeAccount).not.toHaveBeenCalled();
    expect(result.current.rawContent).toContain('仍有 1 笔关联流水');

    act(() => {
      result.current.resetWorkbench();
    });

    await act(async () => {
      await result.current.handleRecognizeWithPrompt(
        '确认删除现金账户',
        { imageDataUrls: [], pdfDataUrls: [] },
        { task: 'chat', agent: true }
      );
    });

    expect(state.chatCalls).toBe(2);
    expect(removeAccount).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.handleRecognizeWithPrompt(
        '删除现金账户',
        { imageDataUrls: [], pdfDataUrls: [] },
        { task: 'chat', agent: true }
      );
    });

    expect(state.chatCalls).toBe(3);
    expect(removeAccount).not.toHaveBeenCalled();
    expect(result.current.rawContent).toContain('仍有 1 笔关联流水');

    await act(async () => {
      await result.current.handleRecognizeWithPrompt(
        '为什么要删除？',
        { imageDataUrls: [], pdfDataUrls: [] },
        { task: 'chat', agent: true }
      );
    });

    expect(state.chatCalls).toBe(4);
    expect(removeAccount).not.toHaveBeenCalled();
    expect(result.current.rawContent).toContain('尚未收到');

    await act(async () => {
      await result.current.handleRecognizeWithPrompt(
        '确认删除现金账户',
        { imageDataUrls: [], pdfDataUrls: [] },
        { task: 'chat', agent: true }
      );
    });

    expect(state.chatCalls).toBe(5);
    expect(removeAccount).toHaveBeenCalledWith('acc-cash');
    expect(removeCategory).not.toHaveBeenCalled();
    expect(result.current.rawContent).toContain('尚未收到');
    fetchMock.mockRestore();
  });

  it('模型调用 create_transactions 时落账并支持撤销', async () => {
    mockAiSettings();
    const addTransaction = vi.fn(() => 'tx-agent-1');
    const removeTransaction = vi.fn();
    const { fetchMock, state } = mockAgentChatFetch([
      createSseResponse([
        sseToolCallChunk('call_1', 'create_transactions', {
          transactions: [{ type: 'expense', amount: 30, note: '午饭' }]
        }),
        '',
        'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}',
        '',
        'data: [DONE]',
        ''
      ]),
      createSseResponse([
        'data: {"choices":[{"delta":{"content":"已经帮你记下这笔午饭。"}}]}',
        '',
        'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}',
        '',
        'data: [DONE]',
        ''
      ])
    ]);

    const { result } = renderHook(() =>
      useAssistantWorkbench({
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'test-key',
        model: 'test-model',
        categories,
        accounts,
        transactions: [],
        addCategory: vi.fn(),
        addAccount: vi.fn(),
        addTransaction: addTransaction as unknown as AddTransactionAction,
        updateTransaction: vi.fn(),
        removeTransaction,
        restoreTransaction: vi.fn()
      })
    );

    await act(async () => {
      await result.current.handleRecognizeWithPrompt(
        '午饭 30 元',
        { imageDataUrls: [], pdfDataUrls: [] },
        { task: 'chat', agent: true }
      );
    });

    expect(state.chatCalls).toBe(2);
    expect(addTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'expense', amount: 30, note: '午饭' })
    );
    expect(result.current.agentActions).toHaveLength(1);
    expect(result.current.rawContent).toContain('午饭');

    const actionId = result.current.agentActions[0].id;
    act(() => {
      result.current.undoAgentAction(actionId);
    });
    expect(removeTransaction).toHaveBeenCalledWith('tx-agent-1');
    expect(result.current.agentActions).toHaveLength(0);

    fetchMock.mockRestore();
  });

  it('信贷模式改用台账工具,可登记还款并撤销', async () => {
    mockAiSettings();
    const debts = [
      {
        id: 'debt-card',
        name: '招商银行信用卡',
        type: 'credit-card' as const,
        balance: 4200,
        status: 'active' as const,
        entryMode: 'standard' as const
      }
    ];
    const addRepaymentRecord = vi.fn(() => 'rec-agent-1');
    const updateDebt = vi.fn();
    const removeRepaymentRecord = vi.fn();
    const { fetchMock, state } = mockAgentChatFetch([
      createSseResponse([
        sseToolCallChunk('call_credit_1', 'record_repayment', {
          id: 'debt-card',
          amount: 300,
          paidAt: '2026-11-11'
        }),
        '',
        'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}',
        '',
        'data: [DONE]',
        ''
      ]),
      createSseResponse([
        'data: {"choices":[{"delta":{"content":"已登记招商银行信用卡还款 300 元。"}}]}',
        '',
        'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}',
        '',
        'data: [DONE]',
        ''
      ])
    ]);

    const { result } = renderHook(() =>
      useAssistantWorkbench({
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'test-key',
        model: 'test-model',
        categories,
        accounts,
        transactions: [],
        addCategory: vi.fn(),
        addAccount: vi.fn(),
        addTransaction: vi.fn() as unknown as AddTransactionAction,
        updateTransaction: vi.fn(),
        removeTransaction: vi.fn(),
        restoreTransaction: vi.fn(),
        sceneMode: 'credit',
        debts,
        repaymentRecords: [],
        monthlyIncome: 12000,
        addDebt: vi.fn(() => 'debt-new'),
        updateDebt,
        removeDebt: vi.fn(),
        addRepaymentRecord,
        removeRepaymentRecord
      })
    );

    await act(async () => {
      await result.current.handleRecognizeWithPrompt(
        '招行信用卡今天还了 300',
        { imageDataUrls: [], pdfDataUrls: [] },
        { task: 'chat', agent: true }
      );
    });

    const firstBody = state.requestBodies[0] as { tools?: Array<{ function: { name: string } }> };
    const toolNames = (firstBody.tools || []).map((tool) => tool.function.name);
    expect(toolNames).toContain('record_repayment');
    expect(toolNames).not.toContain('create_transactions');

    expect(addRepaymentRecord).toHaveBeenCalledWith(
      expect.objectContaining({ debtId: 'debt-card', amount: 300 })
    );
    expect(result.current.agentActions).toHaveLength(1);
    expect(result.current.agentActions[0].kind).toBe('create');

    const actionId = result.current.agentActions[0].id;
    act(() => {
      result.current.undoAgentAction(actionId);
    });
    expect(removeRepaymentRecord).toHaveBeenCalledWith('rec-agent-1');
    expect(result.current.agentActions).toHaveLength(0);

    fetchMock.mockRestore();
  });

  it('只有片段信息时先自动保存草稿,并把草稿上下文带入模型', async () => {
    mockAiSettings();
    const upsertCreditDraft = vi.fn((payload: { id?: string }) => payload.id || 'draft-auto-1');
    const { fetchMock, state } = mockAgentChatFetch([
      createSseResponse([
        'data: {"choices":[{"delta":{"content":"已先记下京东白条总欠款 2000 元,还缺期数。"}}]}',
        '',
        'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}',
        '',
        'data: [DONE]',
        ''
      ])
    ]);

    const { result } = renderHook(() =>
      useAssistantWorkbench({
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'test-key',
        model: 'test-model',
        categories,
        accounts,
        transactions: [],
        addCategory: vi.fn(),
        addAccount: vi.fn(),
        addTransaction: vi.fn() as unknown as AddTransactionAction,
        updateTransaction: vi.fn(),
        removeTransaction: vi.fn(),
        restoreTransaction: vi.fn(),
        sceneMode: 'credit',
        debts: [],
        repaymentRecords: [],
        creditDrafts: [],
        monthlyIncome: 12000,
        addDebt: vi.fn(() => 'debt-new'),
        updateDebt: vi.fn(),
        removeDebt: vi.fn(),
        addRepaymentRecord: vi.fn(() => 'rec-new'),
        removeRepaymentRecord: vi.fn(),
        upsertCreditDraft,
        removeCreditDraft: vi.fn()
      })
    );

    await act(async () => {
      await result.current.handleRecognizeWithPrompt(
        '京东白条总欠款2000',
        { imageDataUrls: [], pdfDataUrls: [] },
        { task: 'chat', agent: true }
      );
    });

    expect(upsertCreditDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        name: '京东白条',
        balance: 2000,
        sourceTurns: 1
      })
    );
    const firstBody = JSON.stringify(state.requestBodies[0]);
    expect(firstBody).toContain('信贷草稿上下文');
    expect(firstBody).toContain('京东白条');
    expect(result.current.rawContent).toContain('还缺期数');

    fetchMock.mockRestore();
  });

  it('账户提示词能驱动 Agent 创建资金账户并回传结果', async () => {
    mockAiSettings();
    const addAccount = vi.fn(() => 'acc-agent-card');
    const { fetchMock, state } = mockAgentChatFetch([
      createSseResponse([
        sseToolCallChunk('call_account_1', 'create_account', {
          name: '招商银行储蓄卡',
          type: 'savings',
          initialBalance: 5000
        }),
        '',
        'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}',
        '',
        'data: [DONE]',
        ''
      ]),
      createSseResponse([
        'data: {"choices":[{"delta":{"content":"已经为你新建招商银行储蓄卡,初始余额 5000 元。"}}]}',
        '',
        'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}',
        '',
        'data: [DONE]',
        ''
      ])
    ]);

    const { result } = renderHook(() =>
      useAssistantWorkbench({
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'test-key',
        model: 'test-model',
        categories,
        accounts,
        transactions: [],
        addCategory: vi.fn(),
        addAccount,
        addTransaction: vi.fn() as unknown as AddTransactionAction,
        updateTransaction: vi.fn(),
        removeTransaction: vi.fn(),
        restoreTransaction: vi.fn()
      })
    );

    await act(async () => {
      await result.current.handleRecognizeWithPrompt(
        '我新办了一张招商银行储蓄卡,初始余额 5000 元,帮我加到账户里。',
        { imageDataUrls: [], pdfDataUrls: [] },
        { task: 'chat', agent: true }
      );
    });

    expect(state.chatCalls).toBe(2);
    expect(addAccount).toHaveBeenCalledWith('招商银行储蓄卡', 'savings', 5000);
    expect(result.current.agentActions[0]).toMatchObject({ kind: 'create', undoable: true });
    expect(result.current.rawContent).toContain('招商银行储蓄卡');
    expect(JSON.stringify(state.requestBodies[0])).toContain('create_account');
    expect(JSON.stringify(state.requestBodies[0])).toContain('confirmLinkedTransactions');

    fetchMock.mockRestore();
  });

  it('模型不支持工具时降级为普通对话', async () => {
    mockAiSettings();
    const { fetchMock, state } = mockAgentChatFetch([
      () => new Response('unsupported tools', { status: 400 }),
      () => new Response('unsupported tools', { status: 400 }),
      createSseResponse([
        'data: {"choices":[{"delta":{"content":"这个模型暂时不能改账本。"}}]}',
        '',
        'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}',
        '',
        'data: [DONE]',
        ''
      ])
    ]);

    const { result } = renderHook(() =>
      useAssistantWorkbench({
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'test-key',
        model: 'test-model',
        categories,
        accounts,
        transactions: [],
        addCategory: vi.fn(),
        addAccount: vi.fn(),
        addTransaction: vi.fn() as unknown as AddTransactionAction,
        updateTransaction: vi.fn(),
        removeTransaction: vi.fn(),
        restoreTransaction: vi.fn()
      })
    );

    await act(async () => {
      await result.current.handleRecognizeWithPrompt(
        '记一笔午饭',
        { imageDataUrls: [], pdfDataUrls: [] },
        { task: 'chat', agent: true }
      );
    });

    expect(state.chatCalls).toBe(3);
    expect(result.current.rawContent).toContain('暂时不能改账本');

    fetchMock.mockRestore();
  });

  it('流式接口不返回 tool_calls 时回退到非流式请求继续执行工具', async () => {
    mockAiSettings();
    const { fetchMock, state } = mockAgentChatFetch([
      createSseResponse([
        'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}',
        '',
        'data: [DONE]',
        ''
      ]),
      () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: null,
                  tool_calls: [
                    {
                      id: 'call_2',
                      type: 'function',
                      function: { name: 'query_transactions', arguments: '{"keyword":"午餐"}' }
                    }
                  ]
                }
              }
            ]
          }),
          { status: 200 }
        ),
      createSseResponse([
        'data: {"choices":[{"delta":{"content":"本月午餐只有 1 笔。"}}]}',
        '',
        'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}',
        '',
        'data: [DONE]',
        ''
      ])
    ]);

    const { result } = renderHook(() =>
      useAssistantWorkbench({
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'test-key',
        model: 'test-model',
        categories,
        accounts,
        transactions: [],
        addCategory: vi.fn(),
        addAccount: vi.fn(),
        addTransaction: vi.fn() as unknown as AddTransactionAction,
        updateTransaction: vi.fn(),
        removeTransaction: vi.fn(),
        restoreTransaction: vi.fn()
      })
    );

    await act(async () => {
      await result.current.handleRecognizeWithPrompt(
        '这个月午餐花了多少?',
        { imageDataUrls: [], pdfDataUrls: [] },
        { task: 'chat', agent: true }
      );
    });

    expect(state.chatCalls).toBe(3);
    expect(result.current.rawContent).toContain('本月午餐只有 1 笔');

    fetchMock.mockRestore();
  });

  it('工具执行成功后后续轮次失败不应把整轮判为失败', async () => {
    mockAiSettings();
    const addTransaction = vi.fn(() => 'tx-agent-9');
    const { fetchMock, state } = mockAgentChatFetch([
      createSseResponse([
        sseToolCallChunk('call_9', 'create_transactions', {
          transactions: [{ type: 'expense', amount: 18, note: '奶茶' }]
        }),
        '',
        'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}',
        '',
        'data: [DONE]',
        ''
      ]),
      () => new Response('upstream boom', { status: 500 })
    ]);

    const { result } = renderHook(() =>
      useAssistantWorkbench({
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'test-key',
        model: 'test-model',
        categories,
        accounts,
        transactions: [],
        addCategory: vi.fn(),
        addAccount: vi.fn(),
        addTransaction: addTransaction as unknown as AddTransactionAction,
        updateTransaction: vi.fn(),
        removeTransaction: vi.fn(),
        restoreTransaction: vi.fn()
      })
    );

    await act(async () => {
      await result.current.handleRecognizeWithPrompt(
        '奶茶 18 元',
        { imageDataUrls: [], pdfDataUrls: [] },
        { task: 'chat', agent: true }
      );
    });

    expect(state.chatCalls).toBe(2);
    expect(addTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'expense', amount: 18, note: '奶茶' })
    );
    expect(result.current.agentActions).toHaveLength(1);
    expect(result.current.error).toBe('');
    expect(result.current.status).not.toBe('error');
    expect(result.current.rawContent).toContain('奶茶');

    fetchMock.mockRestore();
  });

  it('同一轮已输出说明并执行工具时,后续失败仍应保留回答', async () => {
    mockAiSettings();
    const removeTransaction = vi.fn();
    const { fetchMock, state } = mockAgentChatFetch([
      createSseResponse([
        sse({
          choices: [
            {
              delta: {
                content: '这笔支出其实是借出,我先帮你删掉。',
                tool_calls: [
                  {
                    index: 0,
                    id: 'call_del',
                    type: 'function',
                    function: {
                      name: 'delete_transaction',
                      arguments: JSON.stringify({ id: 'tx-existing' })
                    }
                  }
                ]
              }
            }
          ]
        }),
        '',
        'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}',
        '',
        'data: [DONE]',
        ''
      ]),
      () => new Response('upstream boom', { status: 500 })
    ]);

    const { result } = renderHook(() =>
      useAssistantWorkbench({
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'test-key',
        model: 'test-model',
        categories,
        accounts,
        transactions: [existingTransaction],
        addCategory: vi.fn(),
        addAccount: vi.fn(),
        addTransaction: vi.fn() as unknown as AddTransactionAction,
        updateTransaction: vi.fn(),
        removeTransaction,
        restoreTransaction: vi.fn()
      })
    );

    await act(async () => {
      await result.current.handleRecognizeWithPrompt(
        '昨天那笔 100 其实是借给朋友的',
        { imageDataUrls: [], pdfDataUrls: [] },
        { task: 'chat', agent: true }
      );
    });

    expect(state.chatCalls).toBe(2);
    expect(removeTransaction).toHaveBeenCalledWith('tx-existing');
    expect(result.current.agentActions).toHaveLength(1);
    expect(result.current.rawContent).toContain('这笔支出其实是借出');
    expect(result.current.error).toBe('');
    expect(result.current.status).not.toBe('error');

    fetchMock.mockRestore();
  });
});

describe('useAssistantWorkbench 请求竞态', () => {
  it('重置后旧请求晚到不覆盖新请求的回答与状态', async () => {
    mockAiSettings();
    let resolveFirst: ((response: Response) => void) | null = null;
    let chatCalls = 0;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = String(input);
      if (url.includes('/chat/completions')) {
        chatCalls += 1;
        if (chatCalls === 1) {
          return new Promise<Response>((resolve) => {
            resolveFirst = resolve;
          });
        }
        return Promise.resolve(
          createSseResponse([
            'data: {"choices":[{"delta":{"content":"第二次回答"}}]}',
            '',
            'data: [DONE]',
            ''
          ])
        );
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
    });
    const { result } = renderHook(() =>
      useAssistantWorkbench({
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'test-key',
        model: 'test-model',
        categories,
        accounts,
        transactions: [],
        addCategory: vi.fn(),
        addAccount: vi.fn(),
        addTransaction: vi.fn() as unknown as AddTransactionAction,
        updateTransaction: vi.fn(),
        removeTransaction: vi.fn(),
        restoreTransaction: vi.fn()
      })
    );
    try {
      let firstPromise: Promise<void> | null = null;
      await act(async () => {
        firstPromise = result.current.handleRecognizeWithPrompt('第一次', undefined, {
          task: 'chat'
        });
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
      expect(chatCalls).toBe(1);
      expect(resolveFirst).not.toBeNull();

      act(() => {
        result.current.resetWorkbench();
      });
      await act(async () => {
        await result.current.handleRecognizeWithPrompt('第二次', undefined, { task: 'chat' });
      });
      expect(result.current.rawContent).toBe('第二次回答');

      await act(async () => {
        resolveFirst?.(
          createSseResponse([
            'data: {"choices":[{"delta":{"content":"第一次回答"}}]}',
            '',
            'data: [DONE]',
            ''
          ])
        );
        await firstPromise;
      });
      expect(result.current.rawContent).toBe('第二次回答');
      expect(result.current.status).toBe('idle');
    } finally {
      fetchMock.mockRestore();
    }
  });
});
