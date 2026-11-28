/**
 * Tall Man lettering: the letters that tell two look-alike names apart are capitalised (metFORMIN / metOPROLOL), so a quick glance
 * cannot swap them. The common start is lower case, the differing middle upper case, the common end lower case. When one name
 * contains the other, only the longer name's extra letters are capitalised.
 */
export function tallMan(name: string, other: string): string {
  const a = name.toLowerCase();
  const b = other.toLowerCase();
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const mid = a.slice(pre, a.length - suf);
  if (!mid) return name;
  const head = a.slice(0, pre);
  return (pre ? head : '') + mid.toUpperCase() + a.slice(a.length - suf);
}

/** The names of a look-alike choice, each in Tall Man form against the other, in fixed alphabetical order (never "best match first"). */
export function tallManChoices(options: string[]): { name: string; shown: string }[] {
  return [...options]
    .sort((x, y) => x.localeCompare(y))
    .map((name) => ({ name, shown: tallMan(name, options.find((o) => o !== name) ?? name) }));
}
