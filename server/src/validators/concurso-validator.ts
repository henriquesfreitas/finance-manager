import { z } from 'zod';

export const listConcursosQuerySchema = z.object({
  status: z.enum(['OPEN', 'UPCOMING', 'CLOSED', 'ALL']).optional().default('ALL'),
  locationScope: z.enum(['SANTA_CATARINA', 'REMOTE', 'NACIONAL', 'ALL']).optional().default('ALL'),
  includeDismissed: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
  favoritesOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
  search: z.string().trim().max(200).optional(),
});

export const updateConcursoSchema = z
  .object({
    isFavorite: z.boolean().optional(),
    isDismissed: z.boolean().optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
    status: z.enum(['OPEN', 'UPCOMING', 'CLOSED']).optional(),
  })
  .refine(
    (data) =>
      data.isFavorite !== undefined ||
      data.isDismissed !== undefined ||
      data.notes !== undefined ||
      data.status !== undefined,
    { message: 'At least one updatable field must be provided' },
  );

export type ListConcursosQuery = z.infer<typeof listConcursosQuerySchema>;
export type UpdateConcursoInput = z.infer<typeof updateConcursoSchema>;
