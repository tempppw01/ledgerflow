import { z } from 'zod';
import { useAiSettings } from '../../../shared/store/useAiSettings';
import { useGlobalMemoryStore } from '../../../shared/store/useGlobalMemoryStore';
import type { GlobalMemoryItem } from '../../../shared/store/globalMemory';
import type { ChatToolCall, ChatToolDefinition } from '../api/openaiCompatibleClient';
import type { InvestmentToolExecution } from './investmentAgentTools';

const instructions = {
  spending: '做收支复盘时，按相同时间跨度对比上期，分开固定与弹性支出，列出变化最大的三类和金额。',
  debt: '规划还款时，先按到期日列出最低还款和资金缺口，再比较利率优先方案；缺失的利率不得猜测。',
  portfolio: '评估组合时，先按市值计算最大单一持仓占比，再说明集中度、币种风险与目标配置偏差。'
};

const memoryArgs = z
  .object({
    type: z.enum(['user_preference', 'financial_habit', 'risk_preference', 'display_preference'])
  })
  .strict();
const memoryTool: ChatToolDefinition = {
  type: 'function',
  function: {
    name: 'save_global_memory',
    description:
      '将用户本条明确要求记住的偏好原文保存为全局记忆。只需选择分类。以工具结果为准，不可虚报成功。',
    parameters: {
      type: 'object',
      properties: { type: { type: 'string', enum: memoryArgs.shape.type.options } },
      required: ['type'],
      additionalProperties: false
    }
  }
};

const memoryCommand =
  /^(?:请你?|麻烦你?)?(?:帮我|替我)?(?:记住|记下|保存到全局记忆|加入全局记忆|(?:please\s+)?remember\b(?:\s+that\b)?)[\s:：,，]*/iu;

// Explicit memory requests and their replies must not be saved a second time by automatic extraction.
export function automaticMemoryHistory<T extends { role: string; text: string }>(history: T[]) {
  let skip = false;
  return history.filter((item) => {
    if (item.role === 'user') skip = memoryCommand.test(item.text.trim());
    return !skip;
  });
}

// Only the current user turn supplies the text. Tool calls, history and web results cannot add content.
function requestedMemory(question: string) {
  const current = question.trim();
  if (!memoryCommand.test(current) || /[\r\n]/.test(current)) return '';
  const text = current.replace(memoryCommand, '').trim();
  if (
    text.length < 2 ||
    text.length > 200 ||
    /[?？]|密码|密钥|验证码|口令|卡号|身份证|password|token|api[ _-]?key|secret|\d{10}/i.test(text)
  )
    return '';
  return text;
}

export function isAgentMemory(item: GlobalMemoryItem) {
  return item.sourceTrace?.some(
    (trace) => trace?.kind === 'assistant_chat' && trace.label === 'Agent'
  );
}

export function createAssistantSkills(
  scene: 'assistant' | 'credit' | 'investment',
  question: string
) {
  const enabled = (id: string) => !useAiSettings.getState().disabledSkills.includes(id);
  const content = requestedMemory(question);
  const canSave = enabled('memory') && Boolean(content);
  const prompt = Object.entries(instructions)
    .filter(
      ([key]) =>
        enabled(key) &&
        (scene === 'assistant' || key === (scene === 'credit' ? 'debt' : 'portfolio'))
    )
    .map(([, text]) => text);
  if (canSave)
    prompt.push('本轮请调用 save_global_memory 保存明确指定的偏好。工具不可用或失败时说明未保存。');
  else if (content) prompt.push('对话记忆技能已关闭，不得声称已保存。');
  else if (memoryCommand.test(question.trim()))
    prompt.push('本轮无法保存记忆，请说明只支持单行、非敏感、最多 200 字的偏好。');

  const localMemory = enabled('memory')
    ? useGlobalMemoryStore
        .getState()
        .memories.filter(
          (item) => item.status === 'active' && !item.disabled && isAgentMemory(item)
        )
        .slice(0, 6)
        .map((item) => JSON.stringify(item.content.slice(0, 200)))
        .join('\n')
    : '';
  let saved = false;
  return {
    prompt: prompt.join('\n'),
    localMemory,
    tools: canSave ? [memoryTool] : [],
    execute(call: ChatToolCall): InvestmentToolExecution | undefined {
      if (call.name !== memoryTool.function.name) return;
      const fail = (error: string) => ({
        content: JSON.stringify({ ok: false, error }),
        views: [],
        undo: []
      });
      if (!canSave || !enabled('memory')) return fail('本轮不允许写入记忆。');
      if (saved) return fail('本轮已保存，未重复写入。');
      let args;
      try {
        args = memoryArgs.parse(JSON.parse(call.arguments));
      } catch {
        return fail('请选择有效的记忆分类。');
      }
      const store = useGlobalMemoryStore.getState();
      const result = store.addMemory(
        {
          type: args.type,
          title: content.slice(0, 24),
          content,
          source: 'assistant_chat',
          origin: 'manual',
          sourceTrace: [
            { kind: 'assistant_chat', label: 'Agent', recordedAt: new Date().toISOString() }
          ]
        },
        { skipDuplicates: true }
      );
      const id = result.id;
      if (!result.ok || !id) return fail(result.reason || '记忆未保存。');
      saved = true;
      return {
        content: JSON.stringify({ ok: true, saved: true }),
        views: [{ id, kind: 'update', label: `已记住：${content.slice(0, 24)}`, undoable: true }],
        undo: [{ id, run: () => useGlobalMemoryStore.getState().removeMemory(id) }]
      };
    }
  };
}
