import { sendAiChat } from '../api/openaiCompatibleClient';
import type { ChatToolCall } from '../api/openaiCompatibleClient';
import {
  CREDIT_ANALYSIS_AGENT_PROMPT,
  buildRepaymentPromptContext
} from '../workbench/workbenchUtils';
import { calculateDebtSummary } from '../../debt/model/debtMetrics';
import { buildCreditDraftPromptContext } from '../../debt/model/creditDrafts';
import type { AgentActionView, AgentToolExecution } from './assistantAgentTools';
import {
  CREDIT_AGENT_INSTRUCTIONS,
  CREDIT_AGENT_TOOLS,
  executeCreditToolCall,
  type CreditAgentContext
} from './creditAgentTools';

type SendAiChatInput = Parameters<typeof sendAiChat>[0];
type AgentMessage = SendAiChatInput['messages'][number];

/** 还款管理页与信贷管家共用的 Agent 单次提问内最大「模型 → 工具 → 模型」轮次。 */
const MAX_CREDIT_AGENT_ROUNDS = 5;
const CONFIRMATION_ARGS: Record<string, string> = {
  delete_repayment_record: 'confirm',
  delete_debt: 'confirmLinkedRecords',
  promote_credit_draft: 'confirm'
};

function hasExplicitCreditConfirmation(text: string, target: string): boolean {
  let normalized = text.trim().replace(/[，。！!？?\s]/g, '');
  if (!normalized || /不|别|不要|暂时|先不|取消|等等|为什么|怎么|能不能|是否/.test(normalized)) {
    return false;
  }
  if (!target) {
    return /^(确认|确定|同意|可以|好的|好|继续|执行|删吧|删除吧|没问题)(删除|删掉|移除|转正|登记|执行)?$/i.test(
      normalized
    );
  }
  if (!normalized.toLowerCase().includes(target.toLowerCase())) return false;
  normalized = normalized.replace(new RegExp(target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '');
  return /^(是的|对|好|好的|可以|同意|确认|确定|继续|执行|删吧|删除吧|没问题)(删除|删掉|移除|转正|登记|执行)?[\u4e00-\u9fffA-Za-z0-9_-]*(负债|还款|流水|草稿|账户|分类)?(吧|呀|啊)?$/i.test(
    normalized
  );
}

function resolveConfirmationTarget(call: ChatToolCall, ctx: CreditAgentContext): string {
  try {
    const args = JSON.parse(call.arguments) as Record<string, unknown>;
    const explicitName = typeof args.name === 'string' ? args.name.trim() : '';
    if (explicitName) return explicitName;
    if (call.name === 'delete_debt') {
      const id = typeof args.id === 'string' ? args.id : '';
      return ctx.debts.find((debt) => debt.id === id)?.name || '';
    }
    if (call.name === 'delete_repayment_record') {
      const id = typeof args.id === 'string' ? args.id : '';
      const record = ctx.repaymentRecords.find((item) => item.id === id);
      return ctx.debts.find((debt) => debt.id === record?.debtId)?.name || '';
    }
    if (call.name === 'promote_credit_draft') {
      const id = typeof args.draftId === 'string' ? args.draftId : '';
      return ctx.creditDrafts.find((draft) => draft.id === id)?.name || '';
    }
    return '';
  } catch {
    return '';
  }
}

function sanitizeConfirmationArgs(call: ChatToolCall, confirmed: boolean): string {
  const confirmationArg = CONFIRMATION_ARGS[call.name];
  if (!confirmationArg || confirmed) return call.arguments;
  try {
    const args = JSON.parse(call.arguments) as Record<string, unknown>;
    args[confirmationArg] = false;
    return JSON.stringify(args);
  } catch {
    return call.arguments;
  }
}

export interface CreditAgentUndoEntry {
  id: string;
  run: () => void;
}

export interface CreditAgentRunResult {
  content: string;
  reasoning: string;
  actions: AgentActionView[];
  undo: CreditAgentUndoEntry[];
}

/** 组合信贷管家系统提示词:分析边界 + 工具规则 + 当前台账快照。 */
export function buildCreditAgentSystemPrompt(ctx: CreditAgentContext): string {
  const summary = calculateDebtSummary(ctx.debts, ctx.monthlyIncome);
  const repaymentContext = buildRepaymentPromptContext({
    debts: ctx.debts,
    repaymentRecords: ctx.repaymentRecords
  });
  const overview = [
    `当前台账:${ctx.debts.length} 笔负债,总待还 ¥${summary.totalDebt.toFixed(2)}`,
    `每月应还 ¥${summary.totalMinimumPayment.toFixed(2)}`,
    `负债压力 ${(summary.pressureRatio * 100).toFixed(1)}%`,
    `月收入 ¥${(Number(ctx.monthlyIncome) || 0).toFixed(2)}`
  ].join(';');
  const draftContext = buildCreditDraftPromptContext(ctx.creditDrafts);
  return [
    CREDIT_ANALYSIS_AGENT_PROMPT,
    CREDIT_AGENT_INSTRUCTIONS,
    overview,
    repaymentContext,
    draftContext
  ]
    .filter(Boolean)
    .join('\n\n');
}

/**
 * 非流式的信贷 Agent 循环:模型可先读台账、再增删改,最后用自然语言总结。
 * 与服务商不兼容 tools 时自动降级为纯对话。
 */
export async function runCreditAgentCommand(input: {
  baseUrl: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
  text: string;
  ctx: CreditAgentContext;
  signal?: AbortSignal;
  maxRounds?: number;
}): Promise<CreditAgentRunResult> {
  const messages: AgentMessage[] = [{ role: 'user', text: input.text }];
  const actions: AgentActionView[] = [];
  const undo: CreditAgentUndoEntry[] = [];
  const maxRounds = Math.max(1, input.maxRounds ?? MAX_CREDIT_AGENT_ROUNDS);
  let content = '';
  let reasoning = '';
  let toolsAvailable = true;

  const request = (useTools: boolean) =>
    sendAiChat({
      baseUrl: input.baseUrl,
      apiKey: input.apiKey,
      model: input.model,
      systemPrompt: input.systemPrompt,
      messages,
      signal: input.signal,
      tools: useTools ? CREDIT_AGENT_TOOLS : undefined
    });

  for (let round = 0; round < maxRounds; round += 1) {
    let reply;
    try {
      reply = await request(toolsAvailable);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (toolsAvailable && /HTTP_(400|404|422)/.test(message)) {
        toolsAvailable = false;
        reply = await request(false);
      } else {
        throw error;
      }
    }

    content = reply.content || content;
    reasoning = reply.reasoning || reasoning;
    const calls = reply.toolCalls || [];
    const explicitlyConfirmedCalls = new Set(
      calls
        .filter((call) =>
          hasExplicitCreditConfirmation(input.text, resolveConfirmationTarget(call, input.ctx))
        )
        .map((call) => call.id)
    );
    if (calls.length === 0) break;

    messages.push({
      role: 'assistant',
      text: reply.content || '',
      toolCalls: calls.map((call) => ({
        id: call.id,
        type: 'function' as const,
        function: {
          name: call.name,
          arguments: sanitizeConfirmationArgs(call, explicitlyConfirmedCalls.has(call.id))
        }
      }))
    });

    calls.forEach((call) => {
      let execution: AgentToolExecution;
      const safeCall = CONFIRMATION_ARGS[call.name]
        ? { ...call, arguments: sanitizeConfirmationArgs(call, explicitlyConfirmedCalls.has(call.id)) }
        : call;
      try {
        execution = executeCreditToolCall(safeCall, input.ctx);
      } catch (error) {
        execution = {
          content: JSON.stringify({
            ok: false,
            error: error instanceof Error ? error.message : '工具执行失败'
          }),
          views: [],
          undo: []
        };
      }
      actions.push(...execution.views);
      undo.push(...execution.undo);
      messages.push({ role: 'tool', text: execution.content, toolCallId: call.id });
    });
  }

  return { content, reasoning, actions, undo };
}
