import { z } from 'zod';

export const LlmItem = z.object({
  type: z.enum(['medicine', 'routine', 'followup']),
  heard: z.string().describe('The exact words from the transcript that name this item'),
  name: z.string(),
  dose: z.number().nullable(),
  unit: z.string().nullable(),
  times: z.array(z.object({
    slot: z.enum(['morning', 'afternoon', 'evening', 'night', 'bedtime', 'custom']),
    time: z.string().describe('HH:mm, 24h'),
    food: z.enum(['before', 'after', 'any']),
    quantity: z.number().nullable(),
  })),
  durationValue: z.number().nullable(),
  durationUnit: z.enum(['day', 'week', 'month']).nullable(),
  freq: z.number().nullable().describe('Times per day if the doctor said e.g. "twice a day"'),
  notes: z.string().nullable(),
});

export const LlmOutput = z.object({
  items: z.array(LlmItem),
  uncertain: z.array(z.object({ itemIndex: z.number(), field: z.string(), reason: z.string() })),
  commands: z.array(z.string()),
});

