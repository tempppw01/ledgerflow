import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DebtItem, RepaymentRecord } from '../../debt/model/debtMetrics';
import { sendAiChat } from '../api/openaiCompatibleClient';
import type { ChatToolCall } from '../api/openaiCompatibleClient';
import type { CreditAgentContext } from './creditAgentTools';
import { runCreditAgentCommand } from './creditAgentRunner';

vi.mock('../api/openaiCompatibleClient', () => ({
  sendAiChat: vi.fn()
}));

function createContext(): CreditAgentContext {
  const debt: DebtItem = {
    id: 'debt-card',
    name: '卡A',
    type: 'credit-card',
    balance: 4200,
    status: 'active',
    entryMode: 'standard'
  };
  const repayment: RepaymentRecord = {
    id: 'repayment-1',
    debtId: debt.id,
    amount: 500,
    paidAt: '2026-11-05',
    recordMode: 'manual',
    createdAt: '2026-11-05T00:00:00.000Z'
  };
  return {
    debts: [debt],
    repaymentRecords: [repayment],
    creditDrafts: [],
    monthlyIncome: 10000,
    now: new Date('2026-11-12T00:00:00.000Z'),
    addDebt: vi.fn(() => 'debt-new'),
    updateDebt: vi.fn(),
    removeDebt: vi.fn(),
    addRepaymentRecord: vi.fn(() => 'repayment-new'),
    removeRepaymentRecord: vi.fn(),
    upsertCreditDraft: vi.fn(() => 'draft-new'),
    removeCreditDraft: vi.fn()
  };
}

function deleteCall(confirm: boolean): ChatToolCall {
  return {
    id: 'call-delete-repayment',
    name: 'delete_repayment_record',
    arguments: JSON.stringify({ id: 'repayment-1', confirm })
  };
}

function toolReply(call: ChatToolCall) {
  return { content: '', reasoning: '', toolCalls: [call] };
}

function runCommand(text: string, ctx: CreditAgentContext) {
  return runCreditAgentCommand({
    baseUrl: 'https://api.example.com/v1',
    apiKey: 'test-key',
    model: 'test-model',
    systemPrompt: 'test',
    text,
    ctx,
    maxRounds: 1
  });
}

describe('credit Agent confirmation guard', () => {
  beforeEach(() => vi.mocked(sendAiChat).mockReset());

  it('does not treat a deletion request as confirmation, even if the model sends confirm=true', async () => {
    const ctx = createContext();
    vi.mocked(sendAiChat).mockResolvedValueOnce(toolReply(deleteCall(true)));

    const result = await runCommand('请删除这笔还款流水', ctx);

    expect(ctx.removeRepaymentRecord).not.toHaveBeenCalled();
    expect(result.actions).toHaveLength(0);
    expect(vi.mocked(sendAiChat).mock.calls).toHaveLength(1);
  });

  it('does not treat a question as a confirmation, even when it names the debt', async () => {
    const ctx = createContext();
    vi.mocked(sendAiChat).mockResolvedValueOnce(toolReply(deleteCall(true)));

    const result = await runCommand('确认删除卡A的还款流水吗？', ctx);

    expect(ctx.removeRepaymentRecord).not.toHaveBeenCalled();
    expect(result.actions).toHaveLength(0);
  });

  it('does not accept a confirmation for a different debt as authorization', async () => {
    const ctx = createContext();
    vi.mocked(sendAiChat).mockResolvedValueOnce(toolReply(deleteCall(true)));

    const result = await runCommand('确认删除卡B的流水', ctx);

    expect(ctx.removeRepaymentRecord).not.toHaveBeenCalled();
    expect(result.actions).toHaveLength(0);
  });

  it('does not continue a tool-confirmation exchange after the user supplied a question', async () => {
    const ctx = createContext();
    vi.mocked(sendAiChat)
      .mockResolvedValueOnce({ content: '', reasoning: '', toolCalls: [] })
      .mockResolvedValueOnce(toolReply(deleteCall(true)));

    const result = await runCommand('确认删除卡A的还款流水吗？', ctx);

    expect(vi.mocked(sendAiChat)).toHaveBeenCalledTimes(1);
    expect(ctx.removeRepaymentRecord).not.toHaveBeenCalled();
    expect(result.actions).toHaveLength(0);
  });

  it('allows an explicit confirmation that names the affected debt and impact', async () => {
    const ctx = createContext();
    vi.mocked(sendAiChat).mockResolvedValueOnce(toolReply(deleteCall(true)));

    const result = await runCommand('确认删除卡A的流水', ctx);

    expect(ctx.removeRepaymentRecord).toHaveBeenCalledWith('repayment-1');
    expect(result.actions).toHaveLength(1);
  });
});
