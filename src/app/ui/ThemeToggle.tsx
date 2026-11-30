import { NEXT_THEME, THEME_LABEL, useTheme } from '../../theme';
import { Icon } from './Icon';

/** One button that steps System -> Light -> Dark. The label says the current theme and what a press does. */
export function ThemeToggle({ className = '' }: { className?: string }) {
  const [theme, setTheme] = useTheme();
  const icon = theme === 'dark' ? 'moon' : theme === 'light' ? 'sun' : 'monitor';
  return (
    <button type="button" onClick={() => setTheme(NEXT_THEME[theme])} title={`${THEME_LABEL[theme]} (switch to ${THEME_LABEL[NEXT_THEME[theme]].toLowerCase()})`} aria-label={`${THEME_LABEL[theme]}. Switch to ${THEME_LABEL[NEXT_THEME[theme]].toLowerCase()}`} className={`flex h-11 w-11 items-center justify-center rounded-lg text-muted hover:bg-slate-100 ${className}`}>
      <Icon name={icon} className="h-5 w-5" />
    </button>
  );
}

/** The same choice as three buttons, for Settings. */
export function ThemePicker() {
  const [theme, setTheme] = useTheme();
  return (
    <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Theme">
      {(['system', 'light', 'dark'] as const).map((t) => (
        <button key={t} type="button" aria-pressed={theme === t} onClick={() => setTheme(t)} className={`inline-flex min-h-12 items-center gap-2 rounded-full border px-4 text-base font-medium ${theme === t ? 'border-primary bg-primary text-white' : 'border-slate-300 bg-surface text-muted hover:bg-surface-muted'}`}>
          <Icon name={t === 'dark' ? 'moon' : t === 'light' ? 'sun' : 'monitor'} className="h-5 w-5" />
          {t === 'system' ? 'Same as device' : t === 'light' ? 'Light' : 'Dark'}
        </button>
      ))}
    </div>
  );
}

/** A labelled on/off switch for the sidebar. It shows what is on screen now (also when following the device) and sets Light or Dark. */
export function ThemeSwitch() {
  const [theme, setTheme] = useTheme();
  const dark = theme === 'dark' || (theme === 'system' && typeof document !== 'undefined' && document.documentElement.classList.contains('dark'));
  return (
    <button type="button" role="switch" aria-checked={dark} onClick={() => setTheme(dark ? 'light' : 'dark')} className="flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-base font-medium text-muted hover:bg-slate-100">
      <Icon name={dark ? 'moon' : 'sun'} />
      <span className="flex-1 text-left">Dark mode</span>
      <span aria-hidden className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${dark ? 'bg-primary' : 'bg-slate-300'}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${dark ? 'left-[1.375rem]' : 'left-0.5'}`} />
      </span>
    </button>
  );
}
