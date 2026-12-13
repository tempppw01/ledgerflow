import { Brain, ChartPie, CreditCard, ReceiptText } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAiSettings } from '../../shared/store/useAiSettings';

const skills = [
  ['memory', Brain],
  ['spending', ReceiptText],
  ['debt', CreditCard],
  ['portfolio', ChartPie]
] as const;

export function AssistantSkillsPanel() {
  const { t } = useTranslation();
  const disabled = useAiSettings((s) => s.disabledSkills);
  const toggle = useAiSettings((s) => s.setSkillEnabled);
  return (
    <div className="assistant-skills">
      <h3>{t('skills.builtIn')}</h3>
      {skills.map(([id, Icon]) => (
        <div key={id} className="assistant-skill-row">
          <Icon size={20} aria-hidden="true" />
          <div>
            <strong id={`skill-${id}`}>{t(`skills.${id}.name`)}</strong>
            <p id={`skill-${id}-detail`}>{t(`skills.${id}.detail`)}</p>
          </div>
          <label className="settings-toggle-switch">
            <input
              type="checkbox"
              role="switch"
              aria-labelledby={`skill-${id}`}
              aria-describedby={`skill-${id}-detail`}
              checked={!disabled.includes(id)}
              onChange={(e) => toggle(id, e.target.checked)}
            />
            <span aria-hidden="true" />
          </label>
        </div>
      ))}
    </div>
  );
}
