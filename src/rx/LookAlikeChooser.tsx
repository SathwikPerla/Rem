import { tallManChoices } from './tallman';

/**
 * Look-alike names (PRODUCT_PLAN 4.2, critique M5): both names in Tall Man lettering, stacked full width and 16 px apart so a hurried
 * tap cannot land on the wrong one, equal weight, nothing pre-selected, always in alphabetical order. "Something else" is the way out.
 */
export default function LookAlikeChooser({ options, heardAs, onChoose, onOther }: { options: string[]; heardAs?: string; onChoose: (name: string) => void; onOther: () => void }) {
  const choices = tallManChoices(options);
  return (
    <div role="group" aria-label={`Which medicine? ${choices.map((c) => c.name).join(' or ')}`} className="space-y-4">
      <p className="text-base font-medium text-amber-900">
        Which medicine?{heardAs ? <span className="ml-1 font-normal text-muted">Heard “{heardAs}”</span> : null}
      </p>
      <div className="flex flex-col gap-4">
        {choices.map((c) => (
          <button
            key={c.name}
            type="button"
            aria-label={c.name}
            onClick={() => onChoose(c.name)}
            className="min-h-14 w-full rounded-lg border-2 border-amber-400 bg-white px-4 text-left text-xl font-semibold text-ink hover:bg-amber-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {c.shown}
          </button>
        ))}
      </div>
      <button type="button" onClick={onOther} className="min-h-12 w-full rounded-lg px-3 text-base font-medium text-amber-900 underline hover:bg-amber-50">
        Something else: type it
      </button>
    </div>
  );
}
