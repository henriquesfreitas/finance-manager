import React, { useState } from 'react';
import { useController, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  useCreateFixedIncomeInvestment,
  useCreateInvestment,
  useCreateTreasuryInvestment,
  useTreasuryProducts,
} from '@/hooks/useInvestments';
import { VARIABLE_INCOME_SECTORS } from '@/lib/investment-sectors';
import type { FixedIncomeType } from '@/types/investment';

// ─── Top-level & Renda Fixa subtype selectors ─────────────────────────────────

type TopLevelCategory = 'VARIABLE' | 'FIXED_INCOME';
type FixedIncomeSubtype = 'TREASURY' | FixedIncomeType | 'ETF_RF';

const FIXED_INCOME_PLACEHOLDERS: Record<FixedIncomeType, { name: string; ticker: string }> = {
  CDB: { name: 'CDB Banco Inter DI', ticker: 'CDB-INTER-DI' },
  LCI: { name: 'LCI Banco Inter DI', ticker: 'LCI-INTER-DI' },
  LCA: { name: 'LCA Banco do Brasil', ticker: 'LCA-BB-DI' },
  DEBENTURE: { name: 'Debênture Petrobras', ticker: 'PETR17' },
};

// ─── Schemas ──────────────────────────────────────────────────────────────────

const stockSchema = z.object({
  ticker: z
    .string()
    .trim()
    .min(1, 'Ticker is required')
    .max(20, 'Ticker must be at most 20 characters')
    .regex(/^[A-Za-z0-9.\-]+$/, 'Ticker must contain only letters, digits, dots, and hyphens'),
  sector: z.enum(VARIABLE_INCOME_SECTORS as [string, ...string[]], { error: 'Sector is required' }),
});

type StockFormValues = z.infer<typeof stockSchema>;

const treasurySchema = z.object({
  treasuryProductId: z.string().min(1, 'Please select a product'),
});

type TreasuryFormValues = z.infer<typeof treasurySchema>;

const fixedIncomeSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1, 'Name is required')
    .max(120, 'Name must be at most 120 characters'),
  ticker: z
    .string()
    .trim()
    .max(40, 'Code / Ticker must be at most 40 characters')
    .refine(
      (v) => v.length === 0 || /^[A-Za-z0-9.\-]+$/.test(v),
      'Code / Ticker must contain only letters, digits, dots, and hyphens',
    )
    .optional(),
});

type FixedIncomeFormValues = z.infer<typeof fixedIncomeSchema>;

const fixedIncomeEtfSchema = z.object({
  ticker: z
    .string()
    .trim()
    .min(1, 'Ticker is required')
    .max(20, 'Ticker must be at most 20 characters')
    .regex(/^[A-Za-z0-9.\-]+$/, 'Ticker must contain only letters, digits, dots, and hyphens'),
});

type FixedIncomeEtfFormValues = z.infer<typeof fixedIncomeEtfSchema>;

// ─── Stock sub-form (Renda Variável) ──────────────────────────────────────────

interface StockFormProps {
  onSuccess: () => void;
}

function StockForm({ onSuccess }: StockFormProps): React.JSX.Element {
  const createInvestment = useCreateInvestment();

  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<StockFormValues>({
    resolver: zodResolver(stockSchema),
    defaultValues: { ticker: '' },
  });

  const { field: tickerField } = useController({ name: 'ticker', control });

  function handleTickerChange(e: React.ChangeEvent<HTMLInputElement>): void {
    tickerField.onChange(e.target.value.toUpperCase());
  }

  function onSubmit(values: StockFormValues): void {
    createInvestment.mutate(
      { ticker: values.ticker, sector: values.sector },
      {
        onSuccess: () => {
          reset();
          toast.success(`${values.ticker} added to your portfolio`);
          onSuccess();
        },
        onError: (error: Error) => {
          if (error.message.includes('already registered')) {
            toast.error(error.message);
          } else {
            toast.error(`Failed to add ${values.ticker}: ${error.message}`);
          }
        },
      },
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-end gap-2">
        {/* Ticker */}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="add-stock-ticker">Ticker</Label>
          <Input
            id="add-stock-ticker"
            placeholder="ITUB3"
            className="w-40"
            aria-invalid={!!errors.ticker}
            aria-describedby={errors.ticker ? 'add-stock-ticker-error' : undefined}
            {...tickerField}
            onChange={handleTickerChange}
          />
        </div>

        {/* Sector */}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="add-stock-sector">Sector</Label>
          <select
            id="add-stock-sector"
            className="h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 w-52"
            aria-invalid={!!errors.sector}
            aria-describedby={errors.sector ? 'add-stock-sector-error' : undefined}
            {...register('sector')}
          >
            <option value="">Select a sector…</option>
            {VARIABLE_INCOME_SECTORS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <Button type="submit" disabled={createInvestment.isPending}>
          {createInvestment.isPending ? 'Adding…' : 'Add'}
        </Button>
      </div>

      {errors.ticker && (
        <p id="add-stock-ticker-error" className="text-xs text-destructive" role="alert">
          {errors.ticker.message}
        </p>
      )}
      {errors.sector && (
        <p id="add-stock-sector-error" className="text-xs text-destructive" role="alert">
          {errors.sector.message}
        </p>
      )}
    </form>
  );
}

// ─── Treasury sub-form (Tesouro Direto) ───────────────────────────────────────

interface TreasuryFormProps {
  onSuccess: () => void;
}

function TreasuryForm({ onSuccess }: TreasuryFormProps): React.JSX.Element {
  const createTreasury = useCreateTreasuryInvestment();
  const { data: products = [], isLoading: loadingProducts } = useTreasuryProducts();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<TreasuryFormValues>({
    resolver: zodResolver(treasurySchema),
    defaultValues: { treasuryProductId: '' },
  });

  function onSubmit(values: TreasuryFormValues): void {
    const product = products.find((p) => p.id === values.treasuryProductId);
    const productName = product?.name ?? 'Treasury bond';

    createTreasury.mutate(values.treasuryProductId, {
      onSuccess: () => {
        reset();
        toast.success(`${productName} added to your portfolio`);
        onSuccess();
      },
      onError: (error: Error) => {
        if (error.message.includes('already registered')) {
          toast.error(error.message);
        } else {
          toast.error(`Failed to add ${productName}: ${error.message}`);
        }
      },
    });
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-end gap-2">
        {/* Product selector */}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="add-treasury-product">Product</Label>
          <select
            id="add-treasury-product"
            className="h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 w-72"
            aria-invalid={!!errors.treasuryProductId}
            aria-describedby={errors.treasuryProductId ? 'add-treasury-product-error' : undefined}
            disabled={loadingProducts}
            {...register('treasuryProductId')}
          >
            <option value="">
              {loadingProducts ? 'Loading products…' : 'Select a product…'}
            </option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <Button type="submit" disabled={createTreasury.isPending || loadingProducts}>
          {createTreasury.isPending ? 'Adding…' : 'Add'}
        </Button>
      </div>

      {errors.treasuryProductId && (
        <p id="add-treasury-product-error" className="text-xs text-destructive" role="alert">
          {errors.treasuryProductId.message}
        </p>
      )}
    </form>
  );
}

// ─── Fixed Income sub-form (CDB, LCI, LCA, Debênture) ─────────────────────────

interface FixedIncomeFormProps {
  fixedIncomeType: FixedIncomeType;
  onSuccess: () => void;
}

function FixedIncomeForm({ fixedIncomeType, onSuccess }: FixedIncomeFormProps): React.JSX.Element {
  const createFixedIncome = useCreateFixedIncomeInvestment();
  const placeholders = FIXED_INCOME_PLACEHOLDERS[fixedIncomeType];

  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<FixedIncomeFormValues>({
    resolver: zodResolver(fixedIncomeSchema),
    defaultValues: { displayName: '', ticker: '' },
  });

  const { field: tickerField } = useController({ name: 'ticker', control });

  function handleTickerChange(e: React.ChangeEvent<HTMLInputElement>): void {
    tickerField.onChange(e.target.value.toUpperCase());
  }

  function onSubmit(values: FixedIncomeFormValues): void {
    const trimmedTicker = values.ticker?.trim();
    createFixedIncome.mutate(
      {
        fixedIncomeType,
        displayName: values.displayName,
        ...(trimmedTicker ? { ticker: trimmedTicker } : {}),
      },
      {
        onSuccess: () => {
          reset();
          toast.success(`${values.displayName} added to your portfolio`);
          onSuccess();
        },
        onError: (error: Error) => {
          if (error.message.includes('already registered')) {
            toast.error(error.message);
          } else {
            toast.error(`Failed to add ${values.displayName}: ${error.message}`);
          }
        },
      },
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="add-fixed-income-name">Name</Label>
          <Input
            id="add-fixed-income-name"
            placeholder={placeholders.name}
            className="w-60"
            aria-invalid={!!errors.displayName}
            aria-describedby={errors.displayName ? 'add-fixed-income-name-error' : undefined}
            {...register('displayName')}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="add-fixed-income-ticker">
            Code / Ticker <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <Input
            id="add-fixed-income-ticker"
            placeholder={placeholders.ticker}
            className="w-44"
            aria-invalid={!!errors.ticker}
            aria-describedby={errors.ticker ? 'add-fixed-income-ticker-error' : undefined}
            {...tickerField}
            value={tickerField.value ?? ''}
            onChange={handleTickerChange}
          />
        </div>

        <Button type="submit" disabled={createFixedIncome.isPending}>
          {createFixedIncome.isPending ? 'Adding…' : 'Add'}
        </Button>
      </div>

      {errors.displayName && (
        <p id="add-fixed-income-name-error" className="text-xs text-destructive" role="alert">
          {errors.displayName.message}
        </p>
      )}
      {errors.ticker && (
        <p id="add-fixed-income-ticker-error" className="text-xs text-destructive" role="alert">
          {errors.ticker.message}
        </p>
      )}
    </form>
  );
}

// ─── Fixed Income ETF sub-form (ETF Renda Fixa) ───────────────────────────────

interface FixedIncomeEtfFormProps {
  onSuccess: () => void;
}

function FixedIncomeEtfForm({ onSuccess }: FixedIncomeEtfFormProps): React.JSX.Element {
  const createInvestment = useCreateInvestment();

  const {
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<FixedIncomeEtfFormValues>({
    resolver: zodResolver(fixedIncomeEtfSchema),
    defaultValues: { ticker: '' },
  });

  const { field: tickerField } = useController({ name: 'ticker', control });

  function handleTickerChange(e: React.ChangeEvent<HTMLInputElement>): void {
    tickerField.onChange(e.target.value.toUpperCase());
  }

  function onSubmit(values: FixedIncomeEtfFormValues): void {
    createInvestment.mutate(
      { ticker: values.ticker, sector: 'Renda Fixa — ETF' },
      {
        onSuccess: () => {
          reset();
          toast.success(`${values.ticker} added to your portfolio`);
          onSuccess();
        },
        onError: (error: Error) => {
          if (error.message.includes('already registered')) {
            toast.error(error.message);
          } else {
            toast.error(`Failed to add ${values.ticker}: ${error.message}`);
          }
        },
      },
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="add-etf-rf-ticker">Ticker</Label>
          <Input
            id="add-etf-rf-ticker"
            placeholder="GPCA11"
            className="w-40"
            aria-invalid={!!errors.ticker}
            aria-describedby={errors.ticker ? 'add-etf-rf-ticker-error' : undefined}
            {...tickerField}
            onChange={handleTickerChange}
          />
        </div>

        <Button type="submit" disabled={createInvestment.isPending}>
          {createInvestment.isPending ? 'Adding…' : 'Add'}
        </Button>
      </div>

      {errors.ticker && (
        <p id="add-etf-rf-ticker-error" className="text-xs text-destructive" role="alert">
          {errors.ticker.message}
        </p>
      )}
    </form>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

/**
 * Add-investment form with a two-tier taxonomy:
 * Step 1: Renda Variável vs. Renda Fixa.
 * Step 2a (Renda Variável): Ticker + variable-income sector.
 * Step 2b (Renda Fixa): Subtype (Tesouro Direto, CDB, LCI, LCA, Debênture, ETF Renda Fixa).
 *
 * @example <AddInvestmentForm />
 */
export function AddInvestmentForm(): React.JSX.Element {
  const [category, setCategory] = useState<TopLevelCategory>('VARIABLE');
  const [fixedIncomeSubtype, setFixedIncomeSubtype] = useState<FixedIncomeSubtype>('TREASURY');

  function handleCategoryChange(e: React.ChangeEvent<HTMLSelectElement>): void {
    setCategory(e.target.value as TopLevelCategory);
  }

  function handleSubtypeChange(e: React.ChangeEvent<HTMLSelectElement>): void {
    setFixedIncomeSubtype(e.target.value as FixedIncomeSubtype);
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Top-level category & optional fixed-income subtype selectors */}
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="add-investment-type">Type</Label>
          <select
            id="add-investment-type"
            value={category}
            onChange={handleCategoryChange}
            className="h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring w-44"
            aria-label="Investment type"
          >
            <option value="VARIABLE">Renda Variável</option>
            <option value="FIXED_INCOME">Renda Fixa</option>
          </select>
        </div>

        {category === 'FIXED_INCOME' && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="add-fixed-income-subtype">Subtype</Label>
            <select
              id="add-fixed-income-subtype"
              value={fixedIncomeSubtype}
              onChange={handleSubtypeChange}
              className="h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring w-48"
              aria-label="Fixed income subtype"
            >
              <option value="TREASURY">Tesouro Direto</option>
              <option value="CDB">CDB</option>
              <option value="LCI">LCI</option>
              <option value="LCA">LCA</option>
              <option value="DEBENTURE">Debênture</option>
              <option value="ETF_RF">ETF Renda Fixa</option>
            </select>
          </div>
        )}
      </div>

      {/* Conditional sub-form */}
      {category === 'VARIABLE' ? (
        <StockForm onSuccess={() => {}} />
      ) : fixedIncomeSubtype === 'TREASURY' ? (
        <TreasuryForm onSuccess={() => {}} />
      ) : fixedIncomeSubtype === 'ETF_RF' ? (
        <FixedIncomeEtfForm onSuccess={() => {}} />
      ) : (
        <FixedIncomeForm
          key={fixedIncomeSubtype}
          fixedIncomeType={fixedIncomeSubtype}
          onSuccess={() => {}}
        />
      )}
    </div>
  );
}
