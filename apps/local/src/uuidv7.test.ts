import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { uuidv7 } from './uuidv7.js';

describe('uuidv7', () => {
  it('é um UUID válido de versão 7', () => {
    const id = uuidv7();
    expect(z.uuid().safeParse(id).success).toBe(true);
    expect(id[14]).toBe('7');
  });

  it('ordena pelo instante de criação', () => {
    const a = uuidv7(1_700_000_000_000);
    const b = uuidv7(1_700_000_000_001);
    expect(a < b).toBe(true);
  });
});
