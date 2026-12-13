import { z } from 'zod';
import { parseProductUrl } from '../services/promotion-url-service.js';

const MAX_PRICE = 1e16;

export const positiveBrlPriceSchema = z
  .number()
  .positive('Price must be greater than zero')
  .refine((value) => value < MAX_PRICE, 'Price is outside the supported range')
  .refine(
    (value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-7,
    'Price may have at most two decimal places',
  );

export const productUrlSchema = z
  .string()
  .trim()
  .min(1, 'Product URL is required')
  .max(2048, 'Product URL is too long')
  .superRefine((value, ctx) => {
    try {
      parseProductUrl(value);
    } catch (error: unknown) {
      ctx.addIssue({
        code: 'custom',
        message: error instanceof Error ? error.message : 'Invalid product URL',
      });
    }
  });

export const createPromotionSchema = z.object({
  name: z.string().trim().min(1, 'Product name is required').max(200),
  url: productUrlSchema,
  targetPrice: positiveBrlPriceSchema,
  notes: z.string().trim().max(1000).nullable().optional(),
  checkImmediately: z.boolean().optional().default(true),
});

export const updatePromotionSchema = z.object({
  name: z.string().trim().min(1, 'Product name is required').max(200),
  url: productUrlSchema,
  targetPrice: positiveBrlPriceSchema,
  notes: z.string().trim().max(1000).nullable().optional(),
});

export const markBoughtSchema = z.object({
  boughtPrice: positiveBrlPriceSchema.nullable().optional(),
});

export type CreatePromotionInput = z.infer<typeof createPromotionSchema>;
export type UpdatePromotionInput = z.infer<typeof updatePromotionSchema>;
export type MarkBoughtInput = z.infer<typeof markBoughtSchema>;
