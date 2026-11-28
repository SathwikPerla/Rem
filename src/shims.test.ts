import { describe, expect, it } from 'vitest';
import * as core from '@rem/core';
import { matchMedicine } from './lib/fuzzy';
import { T } from './lib/i18n';
import { parseDictation } from './lib/parser';
import { MEDICINES } from './data/medicines';
import { teachableWord } from './engine-guards';

describe('re-export shims for packages/core', () => {
  it('the old import paths resolve to the same code as @rem/core', () => {
    expect(parseDictation).toBe(core.parseDictation);
    expect(matchMedicine).toBe(core.matchMedicine);
    expect(T).toBe(core.T);
    expect(MEDICINES).toBe(core.MEDICINES);
    expect(teachableWord).toBe(core.teachableWord);
  });
});
