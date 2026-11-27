import type { Consent, Identity, Lang } from '../client';
import { CONSENT, languageLabel } from '../logic/labels';
import { Chip } from './kit';

export const ConsentChip = ({ consent }: { consent: Consent }) => {
  const c = CONSENT[consent];
  return <Chip tone={c.tone} icon={c.icon}>{c.word}</Chip>;
};

export const LanguageChip = ({ language }: { language: Lang }) => <Chip tone="neutral">{languageLabel(language)}</Chip>;

export const SharingChip = ({ sharing, name }: { sharing: boolean; name?: string }) =>
  sharing
    ? <Chip tone="good" icon="check">Shares history with you</Chip>
    : <Chip tone="neutral" icon="ban" title={name ? `${name} has not shared their history with this clinic` : undefined}>Not sharing</Chip>;

/** The three chips every row shows for a patient. This is the whole of what the front desk sees (T0). */
export function IdentityChips({ p }: { p: Pick<Identity, 'language' | 'consent'> }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      <LanguageChip language={p.language} />
      <ConsentChip consent={p.consent} />
    </div>
  );
}
