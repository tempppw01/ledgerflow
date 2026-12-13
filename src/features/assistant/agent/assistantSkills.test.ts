import { afterEach, describe, expect, it } from 'vitest';
import { useAiSettings } from '../../../shared/store/useAiSettings';
import { useGlobalMemoryStore } from '../../../shared/store/useGlobalMemoryStore';
import { automaticMemoryHistory, createAssistantSkills } from './assistantSkills';

const call = {
  id: 'test',
  name: 'save_global_memory',
  arguments: JSON.stringify({ type: 'risk_preference' })
};
const question = '请记住：我偏好低风险组合';
afterEach(() => {
  useGlobalMemoryStore.getState().clearMemories();
  useAiSettings.setState({ disabledSkills: [] });
});

describe('assistant skills', () => {
  it('keeps explicit memory turns out of automatic extraction after undo', () => {
    const next = { role: 'user', text: '这个月的预算还剩多少？' };
    expect(
      automaticMemoryHistory([
        { role: 'user', text: question },
        { role: 'assistant', text: '已保存低风险偏好' },
        next
      ])
    ).toEqual([next]);
  });
  it.each(['查账', '不要记住我的偏好', '记住我的密码是123456', '记住我的偏好了吗？'])(
    'rejects unsolicited or unsuitable writes: %s',
    (text) => {
      const skills = createAssistantSkills('assistant', text);
      expect(skills.tools).toHaveLength(0);
      expect(skills.execute(call)?.undo).toHaveLength(0);
      expect(useGlobalMemoryStore.getState().memories).toHaveLength(0);
    }
  );
  it('keeps the user in control of recall, duplicates and in-flight writes', () => {
    const store = useGlobalMemoryStore.getState();
    const skills = createAssistantSkills('investment', question);
    expect(
      skills.execute({ ...call, arguments: '{"type":"risk_preference","content":"other"}' })?.views
    ).toHaveLength(0);
    const saved = skills.execute(call)!;
    expect(saved.views).toHaveLength(1);
    const id = saved.views[0].id;
    expect(createAssistantSkills('credit', '').localMemory).toContain('我偏好低风险组合');
    expect(createAssistantSkills('assistant', question).execute(call)?.undo).toHaveLength(0);
    store.setMemoryDisabled(id, true);
    expect(createAssistantSkills('investment', '').localMemory).toBe('');
    store.setMemoryDisabled(id, false);
    store.archiveMemory(id);
    expect(createAssistantSkills('assistant', '').localMemory).toBe('');
    store.restoreMemory(id);
    const pending = createAssistantSkills('credit', '记住：先列到期日');
    useAiSettings.getState().setSkillEnabled('memory', false);
    expect(pending.execute(call)?.views).toHaveLength(0);
    expect(createAssistantSkills('assistant', question)).toMatchObject({
      localMemory: '',
      tools: []
    });
    expect(useGlobalMemoryStore.getState().memories).toHaveLength(1);
  });
  it('only applies enabled analysis instructions in the relevant workspace', () => {
    expect(createAssistantSkills('investment', '').prompt).toContain('评估组合');
    expect(createAssistantSkills('credit', '').prompt).not.toContain('评估组合');
    useAiSettings.getState().setSkillEnabled('portfolio', false);
    expect(createAssistantSkills('assistant', '').prompt).not.toContain('评估组合');
    expect(createAssistantSkills('investment', '').prompt).toBe('');
  });
});
