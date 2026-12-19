import { DEFAULT_MODELS, PROVIDERS, PROVIDER_LABELS, PROVIDER_MODELS, type Provider, type ProviderStatus } from '@agent-office/shared';
import { modelLabel, providerChoice } from './providers';

/**
 * The provider select, then the model select of that provider. Picking a provider resets the model to its default.
 * `keep` (the agent's current provider) is never greyed out, so an agent can always stay where it is.
 */
export function ProviderModelFields(p: {
  prefix: 'hire' | 'profile';
  provider: Provider;
  model: string;
  statuses: readonly ProviderStatus[];
  keep?: Provider;
  className: string;
  onChange: (provider: Provider, model: string) => void;
}) {
  const choice = (q: Provider) => {
    const s = p.statuses.find((x) => x.provider === q);
    return q === p.keep || !s ? { disabled: false, reason: null } : providerChoice(s);
  };
  return (
    <>
      <label className="block">Provider
        <select data-testid={`${p.prefix}-provider`} value={p.provider} className={p.className}
          onChange={(e) => { const q = e.target.value as Provider; p.onChange(q, DEFAULT_MODELS[q]); }}>
          {PROVIDERS.map((q) => {
            const c = choice(q);
            return <option key={q} value={q} disabled={c.disabled}>{PROVIDER_LABELS[q]}{c.reason ? ` · ${c.reason}` : ''}</option>;
          })}
        </select>
      </label>
      <label className="block">Model
        <select data-testid={`${p.prefix}-model`} value={p.model} className={p.className} onChange={(e) => p.onChange(p.provider, e.target.value)}>
          {PROVIDER_MODELS[p.provider].map((m) => <option key={m} value={m}>{modelLabel(m)}</option>)}
        </select>
      </label>
    </>
  );
}
