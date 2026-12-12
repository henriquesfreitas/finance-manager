import React, { useState } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Pencil, X, Check, Trash2, MessageCircle } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useOrders, useCreateOrder, useUpdateOrder, useDeleteOrder } from '@/hooks/useOrders';
import type { InvestmentListItem } from '@/types/investment';
import type { OrderListItem } from '@/types/order';
import { calculateSellTotalInvested, calculateSellProfit } from '@/lib/investment-calculator';
import {
  getInvestmentDisplayName,
  isPrincipalBasedFixedIncome,
} from '@/lib/investment-helpers';
import { formatQuantity } from '@/lib/utils';
import { getInitialBillsLanguage } from '@/i18n/bills';

// ─── Validation schemas ───────────────────────────────────────────────────────

const orderSchema = z.object({
  type: z.enum(['BUY', 'SELL', 'BONUS', 'SPLIT']),
  quantity: z.number().positive('Quantity must be greater than 0'),
  price: z.number().min(0, 'Price must be 0 or greater'),
  orderDate: z.date(),
  contractedRate: z
    .number()
    .positive('Rate must be greater than 0')
    .max(999.99, 'Rate must be at most 999.99')
    .nullable()
    .optional(),
  code: z
    .string()
    .trim()
    .max(50, 'Code must be at most 50 characters')
    .nullable()
    .optional(),
  maturityDate: z.date().nullable().optional(),
}).refine(
  (data) => data.type === 'SPLIT' || data.price > 0,
  { message: 'Price must be greater than 0', path: ['price'] },
);

type OrderFormValues = z.infer<typeof orderSchema>;

const editOrderSchema = z.object({
  type: z.enum(['BUY', 'SELL', 'BONUS', 'SPLIT']),
  quantity: z.number().positive('Quantity must be greater than 0'),
  price: z.number().min(0, 'Price must be 0 or greater'),
  orderDate: z.date(),
  contractedRate: z
    .number()
    .positive('Rate must be greater than 0')
    .max(999.99, 'Rate must be at most 999.99')
    .nullable()
    .optional(),
  code: z
    .string()
    .trim()
    .max(50, 'Code must be at most 50 characters')
    .nullable()
    .optional(),
  maturityDate: z.date().nullable().optional(),
  averagePriceAtSell: z.number().positive('PM must be greater than 0').nullable().optional(),
}).refine(
  (data) => data.type === 'SPLIT' || data.price > 0,
  { message: 'Price must be greater than 0', path: ['price'] },
);

type EditOrderFormValues = z.infer<typeof editOrderSchema>;

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Converts empty number inputs to null so optional Zod number fields validate cleanly. */
function parseOptionalNumber(value: unknown): number | null {
  if (value === '' || value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isNaN(parsed) ? null : parsed;
}

/** Returns today's date as a "YYYY-MM-DD" string using local timezone. */
function todayISOString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Returns true when the selected order date is strictly after today in local timezone. */
function isFutureOrderDate(date: Date): boolean {
  return date.toLocaleDateString('en-CA') > todayISOString();
}

/**
 * Formats an "YYYY-MM-DD" order date as dd/MM/yyyy (pt-BR).
 * Appends T12:00:00 to avoid timezone off-by-one when constructing Date from date-only strings.
 */
function formatOrderDate(dateStr: string): string {
  return new Date(`${dateStr}T12:00:00`).toLocaleDateString('pt-BR');
}

interface FutureOrderDateConfirmDialogProps {
  date: Date | null;
  isPending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * Confirmation alert shown when the user saves an order dated in the future.
 */
function FutureOrderDateConfirmDialog({
  date,
  isPending,
  onCancel,
  onConfirm,
}: FutureOrderDateConfirmDialogProps): React.JSX.Element {
  const language = getInitialBillsLanguage();
  const formattedDate = date ? formatOrderDate(date.toLocaleDateString('en-CA')) : '';
  const copy = language === 'pt'
    ? {
        title: 'Data da ordem está no futuro',
        description: `A data selecionada (${formattedDate}) está no futuro. Deseja prosseguir mesmo assim?`,
        cancel: 'Cancelar',
        confirm: 'Prosseguir mesmo assim',
      }
    : {
        title: 'Order date is in the future',
        description: `The selected order date (${formattedDate}) is in the future. Do you want to proceed anyway?`,
        cancel: 'Cancel',
        confirm: 'Proceed anyway',
      };

  return (
    <AlertDialog open={date !== null} onOpenChange={(open) => { if (!open && !isPending) onCancel(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{copy.title}</AlertDialogTitle>
          <AlertDialogDescription>{copy.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending} onClick={onCancel}>
            {copy.cancel}
          </AlertDialogCancel>
          <AlertDialogAction disabled={isPending} onClick={onConfirm}>
            {copy.confirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Computes the order total from decimal string fields. */
function computeTotal(quantity: string, price: string): string {
  return (parseFloat(quantity) * parseFloat(price)).toFixed(2);
}

/** Returns Tailwind text-color class based on order type. */
function orderTypeColorClass(type: string): string {
  if (type === 'BUY') return 'text-green-600';
  if (type === 'SELL') return 'text-red-600';
  if (type === 'BONUS') return 'text-blue-600';
  return 'text-purple-600'; // SPLIT
}

interface OrderAssetMode {
  isTreasury: boolean;
  isFixedIncome: boolean;
  isPrincipalFixedIncome: boolean;
  isDebenture: boolean;
}

// ─── Sub-components ───────────────────────────────────────────────────────────

interface OrderFormProps {
  investmentId: string;
  mode: OrderAssetMode;
  onSuccess: () => void;
}

/**
 * Form for adding a new order.
 * - STOCK (including ETF Renda Fixa): BUY/SELL/BONUS/SPLIT with Quantity + Unit Price.
 * - TREASURY: BUY/SELL/BONUS/SPLIT with Quantity + Total Invested + optional Rate.
 * - FIXED_INCOME (CDB/LCI/LCA): BUY (Amount Invested -> qty=amount, price=1) / SELL (Redeemed Principal + Amount Received -> price=received/principal) + optional Code, Rate, Maturity Date.
 * - FIXED_INCOME (DEBENTURE): BUY/SELL with Quantity + Total Invested/Received + optional Code, Rate, Maturity Date.
 */
function OrderForm({ investmentId, mode, onSuccess }: OrderFormProps): React.JSX.Element {
  const { isTreasury, isFixedIncome, isPrincipalFixedIncome, isDebenture } = mode;
  const usesTotalDerivedPrice = isTreasury || isDebenture;

  const createOrder = useCreateOrder(investmentId);
  const [totalAmount, setTotalAmount] = React.useState<string>('');
  const [pendingFutureOrder, setPendingFutureOrder] = React.useState<OrderFormValues | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    control,
    watch,
    setValue,
    formState: { errors },
  } = useForm<OrderFormValues>({
    resolver: zodResolver(orderSchema),
    defaultValues: {
      type: 'BUY',
      price: isPrincipalFixedIncome ? 1 : (undefined as unknown as number),
      orderDate: new Date(`${todayISOString()}T12:00:00`),
      code: '',
      maturityDate: null,
    },
  });

  const selectedType = watch('type');
  const quantity = watch('quantity');

  // Manage implicit/derived price fields cleanly across asset kinds & order types
  React.useEffect(() => {
    if (selectedType === 'SPLIT') {
      setValue('price', 0);
      return;
    }
    if (isPrincipalFixedIncome && selectedType === 'BUY') {
      setValue('price', 1);
      return;
    }
    if ((usesTotalDerivedPrice || (isPrincipalFixedIncome && selectedType === 'SELL')) && totalAmount && quantity > 0) {
      const total = parseFloat(totalAmount);
      if (!Number.isNaN(total) && total > 0) {
        setValue('price', total / quantity);
      }
    }
  }, [selectedType, isPrincipalFixedIncome, usesTotalDerivedPrice, totalAmount, quantity, setValue]);

  function submitOrder(values: OrderFormValues): void {
    // SPLIT orders don't have a price — force it to 0; principal-based BUY always uses price = 1
    const payload =
      values.type === 'SPLIT'
        ? { ...values, price: 0 }
        : isPrincipalFixedIncome && values.type === 'BUY'
          ? { ...values, price: 1 }
          : values;

    const { contractedRate, code, maturityDate, ...orderValues } = payload;
    const trimmedCode = code?.trim();
    const sanitized = {
      ...orderValues,
      ...(contractedRate != null && !Number.isNaN(contractedRate)
        ? { contractedRate }
        : {}),
      ...(trimmedCode ? { code: trimmedCode.toUpperCase() } : {}),
      ...(maturityDate instanceof Date && !Number.isNaN(maturityDate.getTime())
        ? { maturityDate }
        : {}),
    };

    createOrder.mutate(sanitized, {
      onSuccess: () => {
        toast.success('Order added successfully');
        reset({
          type: 'BUY',
          quantity: undefined as unknown as number,
          price: isPrincipalFixedIncome ? 1 : (undefined as unknown as number),
          contractedRate: undefined,
          code: '',
          maturityDate: null,
          orderDate: new Date(`${todayISOString()}T12:00:00`),
        });
        setTotalAmount('');
        onSuccess();
      },
      onError: (error: Error) => {
        toast.error(error.message);
      },
    });
  }

  function onSubmit(values: OrderFormValues): void {
    if (isFutureOrderDate(values.orderDate)) {
      setPendingFutureOrder(values);
      return;
    }
    submitOrder(values);
  }

  function handleConfirmFutureOrder(): void {
    if (!pendingFutureOrder) return;
    const values = pendingFutureOrder;
    setPendingFutureOrder(null);
    submitOrder(values);
  }

  const quantityLabel =
    selectedType === 'SPLIT'
      ? 'Factor (e.g. 2 for 2:1)'
      : isPrincipalFixedIncome
        ? selectedType === 'SELL'
          ? 'Redeemed Principal (R$)'
          : 'Amount Invested (R$)'
        : 'Quantity';

  const quantityPlaceholder =
    selectedType === 'SPLIT'
      ? '2'
      : isPrincipalFixedIncome
        ? '2000.00'
        : isTreasury
          ? '1.23'
          : isDebenture
            ? '2'
            : '100';

  const needsHiddenPrice =
    usesTotalDerivedPrice || isPrincipalFixedIncome;

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="grid gap-4">
      {/* Order Type */}
      <div className="grid gap-1.5">
        <Label htmlFor="order-type">Type</Label>
        <Controller
          name="type"
          control={control}
          render={({ field }) => (
            <select
              id="order-type"
              className={`flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm font-medium shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 ${orderTypeColorClass(field.value)}`}
              aria-invalid={!!errors.type}
              value={field.value}
              onChange={(e) => {
                field.onChange(e);
                setTotalAmount('');
              }}
            >
              <option value="BUY" className="text-green-600">BUY</option>
              <option value="SELL" className="text-red-600">SELL</option>
              {!isFixedIncome && (
                <>
                  <option value="BONUS" className="text-blue-600">BONUS</option>
                  <option value="SPLIT" className="text-purple-600">SPLIT</option>
                </>
              )}
            </select>
          )}
        />
        {errors.type && (
          <p className="text-xs text-destructive" role="alert">
            {errors.type.message}
          </p>
        )}
      </div>

      {/* Quantity / Principal / Factor */}
      <div className="grid gap-1.5">
        <Label htmlFor="order-quantity">{quantityLabel}</Label>
        <Input
          id="order-quantity"
          type="number"
          step="any"
          placeholder={quantityPlaceholder}
          aria-invalid={!!errors.quantity}
          {...register('quantity', { valueAsNumber: true })}
        />
        {errors.quantity && (
          <p className="text-xs text-destructive" role="alert">
            {errors.quantity.message}
          </p>
        )}
      </div>

      {/* Principal-based FIXED_INCOME SELL: Amount Received — derives price = received / principal */}
      {isPrincipalFixedIncome && selectedType === 'SELL' && (
        <div className="grid gap-1.5">
          <Label htmlFor="order-received">Amount Received (R$)</Label>
          <Input
            id="order-received"
            type="number"
            step="any"
            placeholder="2400.00"
            value={totalAmount}
            onChange={(e) => setTotalAmount(e.target.value)}
          />
          {totalAmount && quantity > 0 && !Number.isNaN(parseFloat(totalAmount)) && (
            <p className="text-xs text-muted-foreground">
              Realized return: R$ {(parseFloat(totalAmount) - quantity).toFixed(2)}
            </p>
          )}
          {errors.price && (
            <p className="text-xs text-destructive" role="alert">
              {errors.price.message}
            </p>
          )}
        </div>
      )}

      {/* Treasury & Debênture: Total Invested / Received — derives unit price */}
      {usesTotalDerivedPrice && selectedType !== 'SPLIT' && (
        <div className="grid gap-1.5">
          <Label htmlFor="order-total">
            {selectedType === 'SELL' ? 'Total Received (R$)' : 'Total Invested (R$)'}
          </Label>
          <Input
            id="order-total"
            type="number"
            step="any"
            placeholder="5000.00"
            value={totalAmount}
            onChange={(e) => setTotalAmount(e.target.value)}
          />
          {totalAmount && quantity > 0 && !Number.isNaN(parseFloat(totalAmount)) && (
            <p className="text-xs text-muted-foreground">
              Unit price: R$ {(parseFloat(totalAmount) / quantity).toFixed(2)}
            </p>
          )}
          {errors.price && (
            <p className="text-xs text-destructive" role="alert">
              {errors.price.message}
            </p>
          )}
        </div>
      )}

      {/* Unit Price — shown for STOCK (including ETF Renda Fixa), hidden for SPLIT */}
      {!usesTotalDerivedPrice && !isPrincipalFixedIncome && selectedType !== 'SPLIT' && (
        <div className="grid gap-1.5">
          <Label htmlFor="order-price">Unit Price (R$)</Label>
          <Input
            id="order-price"
            type="number"
            step="any"
            placeholder="28.50"
            aria-invalid={!!errors.price}
            {...register('price', { valueAsNumber: true })}
          />
          {errors.price && (
            <p className="text-xs text-destructive" role="alert">
              {errors.price.message}
            </p>
          )}
        </div>
      )}

      {/* Hidden price field for derived/principal-based orders */}
      {needsHiddenPrice && <input type="hidden" {...register('price', { valueAsNumber: true })} />}

      {/* Contract / B3 Code — optional for FIXED_INCOME (both BUY and SELL) */}
      {isFixedIncome && (
        <div className="grid gap-1.5">
          <Label htmlFor="order-code">
            Code / Código <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <Input
            id="order-code"
            placeholder={isDebenture ? 'PETR17' : 'CDB52675207'}
            aria-invalid={!!errors.code}
            {...register('code')}
          />
          {errors.code && (
            <p className="text-xs text-destructive" role="alert">
              {errors.code.message}
            </p>
          )}
        </div>
      )}

      {/* Contracted Rate — optional for TREASURY and FIXED_INCOME on BUY */}
      {(isTreasury || isFixedIncome) && selectedType === 'BUY' && (
        <div className="grid gap-1.5">
          <Label htmlFor="order-rate">
            Contracted Rate (%) <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <Input
            id="order-rate"
            type="number"
            step="0.01"
            placeholder={isFixedIncome ? '100.00' : '6.50'}
            aria-invalid={!!errors.contractedRate}
            {...register('contractedRate', { setValueAs: parseOptionalNumber })}
          />
          {errors.contractedRate && (
            <p className="text-xs text-destructive" role="alert">
              {errors.contractedRate.message}
            </p>
          )}
        </div>
      )}

      {/* Maturity Date — optional for FIXED_INCOME on BUY */}
      {isFixedIncome && selectedType === 'BUY' && (
        <div className="grid gap-1.5">
          <Label htmlFor="order-maturity-date">
            Maturity Date <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <Controller
            name="maturityDate"
            control={control}
            render={({ field }) => (
              <Input
                id="order-maturity-date"
                type="date"
                aria-invalid={!!errors.maturityDate}
                value={field.value instanceof Date ? field.value.toISOString().slice(0, 10) : ''}
                onChange={(e) =>
                  field.onChange(
                    e.target.value ? new Date(`${e.target.value}T12:00:00`) : null,
                  )
                }
              />
            )}
          />
          {errors.maturityDate && (
            <p className="text-xs text-destructive" role="alert">
              {errors.maturityDate.message}
            </p>
          )}
        </div>
      )}

      {/* Order Date */}
      <div className="grid gap-1.5">
        <Label htmlFor="order-date">Order Date</Label>
        <Controller
          name="orderDate"
          control={control}
          render={({ field }) => (
            <Input
              id="order-date"
              type="date"
              aria-invalid={!!errors.orderDate}
              value={field.value instanceof Date ? field.value.toISOString().slice(0, 10) : ''}
              onChange={(e) =>
                field.onChange(
                  e.target.value ? new Date(`${e.target.value}T12:00:00`) : null,
                )
              }
            />
          )}
        />
        {errors.orderDate && (
          <p className="text-xs text-destructive" role="alert">
            {errors.orderDate.message}
          </p>
        )}
      </div>

      <Button type="submit" disabled={createOrder.isPending}>
        {createOrder.isPending ? 'Adding…' : 'Add Order'}
      </Button>
      <FutureOrderDateConfirmDialog
        date={pendingFutureOrder?.orderDate ?? null}
        isPending={createOrder.isPending}
        onCancel={() => setPendingFutureOrder(null)}
        onConfirm={handleConfirmFutureOrder}
      />
    </form>
  );
}

interface EditOrderRowProps {
  order: OrderListItem;
  investmentId: string;
  mode: OrderAssetMode;
  colSpan: number;
  onCancel: () => void;
  onSaved: () => void;
}

/**
 * Inline edit row that replaces a history row when the user clicks the edit icon.
 * Pre-fills all fields from the existing order record.
 */
function EditOrderRow({
  order,
  investmentId,
  mode,
  colSpan,
  onCancel,
  onSaved,
}: EditOrderRowProps): React.JSX.Element {
  const { isFixedIncome, isPrincipalFixedIncome } = mode;
  const updateOrder = useUpdateOrder(investmentId);
  const [pendingFutureEdit, setPendingFutureEdit] = React.useState<EditOrderFormValues | null>(null);
  const initialTotal = (parseFloat(order.quantity) * parseFloat(order.price)).toFixed(2);
  const [receivedAmount, setReceivedAmount] = React.useState<string>(initialTotal);

  const {
    register,
    handleSubmit,
    control,
    watch,
    setValue,
    formState: { errors },
  } = useForm<EditOrderFormValues>({
    resolver: zodResolver(editOrderSchema),
    defaultValues: {
      type: order.type,
      quantity: parseFloat(order.quantity),
      price: parseFloat(order.price),
      orderDate: new Date(`${order.orderDate}T12:00:00`),
      contractedRate:
        order.contractedRate !== null && order.contractedRate !== undefined
          ? parseFloat(order.contractedRate)
          : null,
      code: order.code ?? '',
      maturityDate: order.maturityDate ? new Date(`${order.maturityDate}T12:00:00`) : null,
      averagePriceAtSell:
        order.averagePriceAtSell !== null && order.averagePriceAtSell !== undefined
          ? parseFloat(order.averagePriceAtSell)
          : null,
    },
  });

  const selectedType = watch('type');
  const quantity = watch('quantity');

  React.useEffect(() => {
    if (!isPrincipalFixedIncome) return;
    if (selectedType === 'BUY') {
      setValue('price', 1);
      return;
    }
    if (selectedType === 'SELL' && receivedAmount && quantity > 0) {
      const total = parseFloat(receivedAmount);
      if (!Number.isNaN(total) && total > 0) {
        setValue('price', total / quantity);
      }
    }
  }, [isPrincipalFixedIncome, selectedType, receivedAmount, quantity, setValue]);

  function submitEdit(values: EditOrderFormValues): void {
    const contractedRate =
      values.contractedRate != null && !Number.isNaN(values.contractedRate)
        ? values.contractedRate
        : null;
    const trimmedCode = values.code?.trim();
    const code = trimmedCode ? trimmedCode.toUpperCase() : null;
    const maturityDate =
      values.maturityDate instanceof Date && !Number.isNaN(values.maturityDate.getTime())
        ? values.maturityDate
        : null;

    const {
      code: _rawCode,
      maturityDate: _rawMaturityDate,
      contractedRate: _rawRate,
      averagePriceAtSell: _rawPm,
      ...baseValues
    } = values;

    updateOrder.mutate(
      {
        orderId: order.id,
        data: {
          ...baseValues,
          price: isPrincipalFixedIncome && values.type === 'BUY' ? 1 : values.price,
          contractedRate,
          ...(isFixedIncome ? { code, maturityDate: values.type === 'BUY' ? maturityDate : null } : {}),
          // Only send averagePriceAtSell when editing a SELL order
          averagePriceAtSell:
            values.type === 'SELL' ? (values.averagePriceAtSell ?? null) : null,
        },
      },
      {
        onSuccess: () => {
          toast.success('Order updated successfully');
          onSaved();
        },
        onError: (error: Error) => {
          toast.error(error.message);
        },
      },
    );
  }

  function onSubmit(values: EditOrderFormValues): void {
    if (isFutureOrderDate(values.orderDate)) {
      setPendingFutureEdit(values);
      return;
    }
    submitEdit(values);
  }

  function handleConfirmFutureEdit(): void {
    if (!pendingFutureEdit) return;
    const values = pendingFutureEdit;
    setPendingFutureEdit(null);
    submitEdit(values);
  }

  return (
    <TableRow>
      <TableCell colSpan={colSpan}>
        <form
          onSubmit={handleSubmit(onSubmit)}
          className="grid gap-2"
          aria-label="Edit order"
        >
          {/* Row 1: Type + Date side by side */}
          <div className="grid grid-cols-2 gap-2">
            <div className="grid gap-1">
              <Controller
                name="type"
                control={control}
                render={({ field }) => (
                  <select
                    className={`h-9 w-full rounded-md border border-input bg-transparent px-2 py-1 text-sm font-medium shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring ${orderTypeColorClass(field.value)}`}
                    aria-label="Order type"
                    aria-invalid={!!errors.type}
                    value={field.value}
                    onChange={field.onChange}
                  >
                    <option value="BUY" className="text-green-600">BUY</option>
                    <option value="SELL" className="text-red-600">SELL</option>
                    {!isFixedIncome && (
                      <>
                        <option value="BONUS" className="text-blue-600">BONUS</option>
                        <option value="SPLIT" className="text-purple-600">SPLIT</option>
                      </>
                    )}
                  </select>
                )}
              />
              {errors.type && (
                <p className="text-xs text-destructive" role="alert">{errors.type.message}</p>
              )}
            </div>
            <div className="grid gap-1">
              <Controller
                name="orderDate"
                control={control}
                render={({ field }) => (
                  <Input
                    type="date"
                    aria-label="Order date"
                    aria-invalid={!!errors.orderDate}
                    value={field.value instanceof Date ? field.value.toISOString().slice(0, 10) : ''}
                    onChange={(e) =>
                      field.onChange(
                        e.target.value ? new Date(`${e.target.value}T12:00:00`) : null,
                      )
                    }
                  />
                )}
              />
              {errors.orderDate && (
                <p className="text-xs text-destructive" role="alert">{errors.orderDate.message}</p>
              )}
            </div>
          </div>

          {/* Row 2: Quantity/Principal + Price/Received */}
          {isPrincipalFixedIncome ? (
            <div className={selectedType === 'SELL' ? 'grid grid-cols-2 gap-2' : 'grid gap-2'}>
              <div className="grid gap-1">
                <Input
                  type="number"
                  step="any"
                  placeholder={selectedType === 'SELL' ? 'Redeemed Principal (R$)' : 'Amount Invested (R$)'}
                  aria-label={selectedType === 'SELL' ? 'Redeemed Principal' : 'Amount Invested'}
                  aria-invalid={!!errors.quantity}
                  {...register('quantity', { valueAsNumber: true })}
                />
                {errors.quantity && (
                  <p className="text-xs text-destructive" role="alert">{errors.quantity.message}</p>
                )}
              </div>
              {selectedType === 'SELL' && (
                <div className="grid gap-1">
                  <Input
                    type="number"
                    step="any"
                    placeholder="Amount Received (R$)"
                    aria-label="Amount Received"
                    value={receivedAmount}
                    onChange={(e) => setReceivedAmount(e.target.value)}
                  />
                  {errors.price && (
                    <p className="text-xs text-destructive" role="alert">{errors.price.message}</p>
                  )}
                </div>
              )}
              <input type="hidden" {...register('price', { valueAsNumber: true })} />
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <div className="grid gap-1">
                <Input
                  type="number"
                  step="any"
                  placeholder="Quantity"
                  aria-label="Quantity"
                  aria-invalid={!!errors.quantity}
                  {...register('quantity', { valueAsNumber: true })}
                />
                {errors.quantity && (
                  <p className="text-xs text-destructive" role="alert">{errors.quantity.message}</p>
                )}
              </div>
              <div className="grid gap-1">
                <Input
                  type="number"
                  step="any"
                  placeholder="Price"
                  aria-label="Price"
                  aria-invalid={!!errors.price}
                  {...register('price', { valueAsNumber: true })}
                />
                {errors.price && (
                  <p className="text-xs text-destructive" role="alert">{errors.price.message}</p>
                )}
              </div>
            </div>
          )}

          {/* Fixed-income metadata fields: Code (+ Maturity Date on BUY) */}
          {isFixedIncome && (
            <div className={selectedType === 'BUY' ? 'grid grid-cols-2 gap-2' : 'grid gap-2'}>
              <div className="grid gap-1">
                <Input
                  placeholder="Code / Código"
                  aria-label="Code"
                  aria-invalid={!!errors.code}
                  {...register('code')}
                />
                {errors.code && (
                  <p className="text-xs text-destructive" role="alert">{errors.code.message}</p>
                )}
              </div>
              {selectedType === 'BUY' && (
                <div className="grid gap-1">
                  <Controller
                    name="maturityDate"
                    control={control}
                    render={({ field }) => (
                      <Input
                        type="date"
                        aria-label="Maturity date"
                        aria-invalid={!!errors.maturityDate}
                        value={field.value instanceof Date ? field.value.toISOString().slice(0, 10) : ''}
                        onChange={(e) =>
                          field.onChange(
                            e.target.value ? new Date(`${e.target.value}T12:00:00`) : null,
                          )
                        }
                      />
                    )}
                  />
                  {errors.maturityDate && (
                    <p className="text-xs text-destructive" role="alert">{errors.maturityDate.message}</p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Contracted Rate — for BUY orders */}
          {selectedType === 'BUY' && (
            <div className="grid gap-1">
              <Input
                type="number"
                step="0.01"
                placeholder={isFixedIncome ? 'Rate % (e.g. 100.00)' : 'Rate % (e.g. 6.50)'}
                aria-label="Contracted rate"
                aria-invalid={!!errors.contractedRate}
                {...register('contractedRate', { setValueAs: parseOptionalNumber })}
              />
              {errors.contractedRate && (
                <p className="text-xs text-destructive" role="alert">
                  {errors.contractedRate.message}
                </p>
              )}
            </div>
          )}

          {/* PM at sell — only for SELL orders */}
          {selectedType === 'SELL' && (
            <div className="grid gap-1">
              <Input
                type="number"
                step="any"
                placeholder="PM (preço médio)"
                aria-label="Average price at sell (PM)"
                aria-invalid={!!errors.averagePriceAtSell}
                {...register('averagePriceAtSell', { setValueAs: parseOptionalNumber })}
              />
              {errors.averagePriceAtSell && (
                <p className="text-xs text-destructive" role="alert">
                  {errors.averagePriceAtSell.message}
                </p>
              )}
            </div>
          )}

          {/* Actions */}
          <div className="flex justify-end gap-1">
            <Button
              type="submit"
              size="sm"
              variant="ghost"
              disabled={updateOrder.isPending}
              aria-label="Save order"
            >
              <Check className="h-4 w-4 text-green-600" />
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={onCancel}
              aria-label="Cancel edit"
            >
              <X className="h-4 w-4 text-muted-foreground" />
            </Button>
          </div>
          <FutureOrderDateConfirmDialog
            date={pendingFutureEdit?.orderDate ?? null}
            isPending={updateOrder.isPending}
            onCancel={() => setPendingFutureEdit(null)}
            onConfirm={handleConfirmFutureEdit}
          />
        </form>
      </TableCell>
    </TableRow>
  );
}

interface OrderHistoryProps {
  investmentId: string;
  mode: OrderAssetMode;
}

/**
 * Displays the complete order history for an investment with inline edit and delete support.
 * Each row has a pencil icon (edit) and a trash icon (delete with inline confirmation).
 * Always fetches fresh data (staleTime: 0 in useOrders).
 * Shows an error message on fetch failure with no stale data (Req 5.4).
 */
function OrderHistory({ investmentId, mode }: OrderHistoryProps): React.JSX.Element {
  const { isTreasury, isFixedIncome, isPrincipalFixedIncome } = mode;
  const { data: orders, isLoading, isError, error } = useOrders(investmentId);
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const deleteOrder = useDeleteOrder(investmentId);
  const language = getInitialBillsLanguage();
  const metaLabels = language === 'pt'
    ? { code: 'Código', rate: 'Taxa', maturity: 'Vencimento' }
    : { code: 'Code', rate: 'Rate', maturity: 'Maturity' };

  if (isLoading) {
    return (
      <p className="py-4 text-center text-sm text-muted-foreground">Loading orders…</p>
    );
  }

  if (isError) {
    return (
      <p className="py-4 text-center text-sm text-destructive" role="alert">
        Could not load orders: {error.message}
      </p>
    );
  }

  if (!orders || orders.length === 0) {
    return (
      <p className="py-4 text-center text-sm text-muted-foreground">
        No orders recorded yet
      </p>
    );
  }

  const colSpan = isTreasury ? 7 : 6;

  function handleDeleteConfirm(orderId: string): void {
    deleteOrder.mutate(orderId, {
      onSuccess: () => {
        toast.success('Order deleted');
        setConfirmDeleteId(null);
      },
      onError: (err: Error) => {
        toast.error(err.message);
        setConfirmDeleteId(null);
      },
    });
  }

  return (
    <div className="rounded-md border">
      <Table className="table-fixed text-[10px] sm:text-sm">
        <TableHeader>
          <TableRow>
            <TableHead className="overflow-hidden px-0.5">Type</TableHead>
            <TableHead className="overflow-hidden px-0.5 text-right">
              {isPrincipalFixedIncome ? 'Principal' : 'Quantity'}
            </TableHead>
            <TableHead className="overflow-hidden px-0.5 text-right">Price</TableHead>
            {isTreasury && <TableHead className="overflow-hidden px-0.5 text-right">Rate</TableHead>}
            <TableHead className="overflow-hidden px-0.5 text-right">Date</TableHead>
            <TableHead className="overflow-hidden px-0.5 text-right">Total</TableHead>
            <TableHead className="overflow-hidden px-0.5 text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {orders.map((order: OrderListItem) => {
            if (editingOrderId === order.id) {
              return (
                <EditOrderRow
                  key={order.id}
                  order={order}
                  investmentId={investmentId}
                  mode={mode}
                  colSpan={colSpan}
                  onCancel={() => setEditingOrderId(null)}
                  onSaved={() => setEditingOrderId(null)}
                />
              );
            }

            if (confirmDeleteId === order.id) {
              return (
                <TableRow key={order.id} className="bg-destructive/5">
                  <TableCell colSpan={colSpan}>
                    <div className="flex items-center justify-between gap-2 px-1">
                      <span className="text-sm text-destructive">
                        Delete this {order.type} order from {formatOrderDate(order.orderDate)}?
                      </span>
                      <div className="flex gap-1">
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={deleteOrder.isPending}
                          onClick={() => handleDeleteConfirm(order.id)}
                          aria-label="Confirm delete order"
                        >
                          {deleteOrder.isPending ? 'Deleting…' : 'Delete'}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={deleteOrder.isPending}
                          onClick={() => setConfirmDeleteId(null)}
                          aria-label="Cancel delete"
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  </TableCell>
                </TableRow>
              );
            }

            const hasMetadata =
              Boolean(order.code)
              || Boolean(order.maturityDate)
              || (isFixedIncome && order.contractedRate !== null && order.contractedRate !== undefined);

            return (
              <React.Fragment key={order.id}>
                <TableRow>
                  <TableCell className="overflow-hidden px-0.5">
                    <span className={`${orderTypeColorClass(order.type)} font-medium`}>
                      {order.type}
                    </span>
                  </TableCell>
                  <TableCell className="overflow-hidden px-0.5 text-right">
                    {order.type === 'SPLIT'
                      ? `×${formatQuantity(parseFloat(order.quantity))}`
                      : isPrincipalFixedIncome
                        ? parseFloat(order.quantity).toFixed(2)
                        : formatQuantity(parseFloat(order.quantity))}
                  </TableCell>
                  <TableCell className="overflow-hidden px-0.5 text-right">
                    {order.type === 'SPLIT' || isPrincipalFixedIncome
                      ? '—'
                      : parseFloat(order.price).toFixed(2)}
                  </TableCell>
                  {isTreasury && (
                    <TableCell className="overflow-hidden px-0.5 text-right">
                      {order.contractedRate !== null && order.contractedRate !== undefined
                        ? `${parseFloat(order.contractedRate).toFixed(2)}%`
                        : <span className="text-muted-foreground">—</span>}
                    </TableCell>
                  )}
                  <TableCell className="overflow-hidden px-0.5 text-right">
                    {formatOrderDate(order.orderDate)}
                  </TableCell>
                  <TableCell className="overflow-hidden px-0.5 text-right">
                    {order.type === 'SPLIT' ? '—' : computeTotal(order.quantity, order.price)}
                  </TableCell>
                  <TableCell className="overflow-hidden px-0.5 text-right">
                    <div className="flex justify-end gap-0.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 w-7 p-0 sm:h-9 sm:w-9"
                        onClick={() => { setEditingOrderId(order.id); setConfirmDeleteId(null); }}
                        aria-label={`Edit order from ${formatOrderDate(order.orderDate)}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 w-7 p-0 sm:h-9 sm:w-9"
                        onClick={() => { setConfirmDeleteId(order.id); setEditingOrderId(null); }}
                        aria-label={`Delete order from ${formatOrderDate(order.orderDate)}`}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
                {hasMetadata && (
                  <TableRow key={`${order.id}-meta`} className="bg-muted/30 hover:bg-muted/40">
                    <TableCell colSpan={colSpan} className="py-1">
                      <div className="flex flex-wrap gap-x-4 gap-y-0.5 pl-2 text-xs text-muted-foreground">
                        {order.code && (
                          <span>
                            {metaLabels.code}: <span className="font-medium text-foreground">{order.code}</span>
                          </span>
                        )}
                        {isFixedIncome && order.contractedRate !== null && order.contractedRate !== undefined && (
                          <span>
                            {metaLabels.rate}: <span className="font-medium text-foreground">{parseFloat(order.contractedRate).toFixed(2)}%</span>
                          </span>
                        )}
                        {order.maturityDate && (
                          <span>
                            {metaLabels.maturity}: <span className="font-medium text-foreground">{formatOrderDate(order.maturityDate)}</span>
                          </span>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                )}
                {order.type === 'SELL' && order.averagePriceAtSell !== null && (() => {
                  const qty = parseFloat(order.quantity);
                  const sellPrice = parseFloat(order.price);
                  const pm = parseFloat(order.averagePriceAtSell!);
                  const totalSold = qty * sellPrice;
                  const totalInvestedAtSell = calculateSellTotalInvested(qty, pm);
                  const profit = calculateSellProfit(totalSold, totalInvestedAtSell);
                  const profitColor =
                    profit === null
                      ? 'text-muted-foreground'
                      : profit > 0
                      ? 'text-green-600 dark:text-green-400'
                      : profit < 0
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-foreground';
                  return (
                    <TableRow key={`${order.id}-sell-detail`} className="bg-muted/30 hover:bg-muted/40">
                      <TableCell colSpan={colSpan} className="py-1">
                        <div className="flex flex-wrap gap-x-4 gap-y-0.5 pl-2 text-xs text-muted-foreground">
                          {!isPrincipalFixedIncome && (
                            <span>
                              PM: <span className="font-medium text-foreground">R$ {pm.toFixed(2)}</span>
                            </span>
                          )}
                          <span>
                            Investido: <span className="font-medium text-foreground">
                              R$ {totalInvestedAtSell !== null ? totalInvestedAtSell.toFixed(2) : '—'}
                            </span>
                          </span>
                          <span>
                            Vendido: <span className="font-medium text-foreground">R$ {totalSold.toFixed(2)}</span>
                          </span>
                          <span>
                            Lucro:{' '}
                            <span className={`font-semibold ${profitColor}`}>
                              {profit !== null
                                ? `${profit >= 0 ? '+' : ''}R$ ${profit.toFixed(2)}`
                                : '—'}
                            </span>
                          </span>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })()}
              </React.Fragment>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

// ─── Props & main component ───────────────────────────────────────────────────

interface OrderModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  investment: InvestmentListItem | null;
  onOpenTicker: (investment: InvestmentListItem) => void;
}

/**
 * Modal for adding orders and viewing/editing order history for a specific investment.
 */
export function OrderModal({
  open,
  onOpenChange,
  investment,
  onOpenTicker,
}: OrderModalProps): React.JSX.Element | null {
  if (!investment) return null;

  const isTreasury = investment.type === 'TREASURY';
  const isFixedIncome = investment.type === 'FIXED_INCOME';
  const isPrincipalFixedIncome = isPrincipalBasedFixedIncome(investment);
  const mode: OrderAssetMode = {
    isTreasury,
    isFixedIncome,
    isPrincipalFixedIncome,
    isDebenture: isFixedIncome && !isPrincipalFixedIncome,
  };
  const displayName = getInvestmentDisplayName(investment);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1rem)] max-w-[860px] overflow-x-hidden p-4 sm:w-full sm:p-6">
        <DialogHeader className="flex-row items-center justify-between space-y-0 pr-8">
          <DialogTitle className="truncate">{displayName}</DialogTitle>
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto shrink-0 px-0"
            onClick={() => onOpenTicker(investment)}
          >
            <MessageCircle className="mr-1.5 h-4 w-4" />
            Open ticker
          </Button>
        </DialogHeader>

        <div className="grid gap-6 py-2">
          {/* Add order form */}
          <OrderForm
            key={investment.id}
            investmentId={investment.id}
            mode={mode}
            onSuccess={() => {
              // History auto-refreshes via query invalidation in useCreateOrder
            }}
          />

          {/* Order history */}
          <div className="grid gap-2">
            <h3 className="text-sm font-semibold">Order History</h3>
            <OrderHistory investmentId={investment.id} mode={mode} />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
