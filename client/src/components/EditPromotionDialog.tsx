import React, { useState, type SyntheticEvent } from 'react';
import { Loader2, Save, ShoppingBag } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { promotionsCopy, type PromotionsLanguage } from '@/i18n/promotions';
import type { PromotionWatch, UpdatePromotionData } from '@/types/promotion';

interface EditPromotionDialogProps {
  watch: PromotionWatch | null;
  open: boolean;
  language: PromotionsLanguage;
  isSaving: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (id: string, data: UpdatePromotionData) => Promise<void>;
}

export function EditPromotionDialog({
  watch,
  open,
  language,
  isSaving,
  onOpenChange,
  onSave,
}: EditPromotionDialogProps): React.JSX.Element {
  const copy = promotionsCopy[language];
  const [name, setName] = useState(watch?.name ?? '');
  const [url, setUrl] = useState(watch?.url ?? '');
  const [targetPrice, setTargetPrice] = useState(watch ? String(watch.targetPrice) : '');
  const [notes, setNotes] = useState(watch?.notes ?? '');

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!watch) return;
    const parsedPrice = Number(targetPrice);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) return;
    await onSave(watch.id, {
      name: name.trim(),
      url: url.trim(),
      targetPrice: parsedPrice,
      notes: notes.trim() || null,
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{copy.editDialogTitle}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            void handleSubmit(event);
          }}
          className="grid gap-4"
        >
          <label className="grid gap-1.5 text-sm font-medium">
            {copy.productName}
            <Input
              required
              maxLength={200}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </label>
          <label className="grid gap-1.5 text-sm font-medium">
            {copy.productUrl}
            <Input
              required
              type="url"
              maxLength={2048}
              value={url}
              onChange={(event) => {
                setUrl(event.target.value);
              }}
            />
          </label>
          <label className="grid gap-1.5 text-sm font-medium">
            {copy.targetPrice}
            <Input
              required
              type="number"
              step="0.01"
              min="0.01"
              value={targetPrice}
              onChange={(event) => {
                setTargetPrice(event.target.value);
              }}
            />
          </label>
          <label className="grid gap-1.5 text-sm font-medium">
            {copy.notes}
            <Input
              maxLength={1000}
              value={notes}
              placeholder={copy.notesPlaceholder}
              onChange={(event) => {
                setNotes(event.target.value);
              }}
            />
          </label>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              {copy.cancel}
            </Button>
            <Button type="submit" disabled={isSaving}>
              {isSaving ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {copy.saving}
                </>
              ) : (
                <>
                  <Save className="mr-2 h-4 w-4" />
                  {copy.saveChanges}
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface MarkBoughtDialogProps {
  watch: PromotionWatch | null;
  open: boolean;
  language: PromotionsLanguage;
  isSaving: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (id: string, boughtPrice: number | null) => Promise<void>;
}

export function MarkBoughtDialog({
  watch,
  open,
  language,
  isSaving,
  onOpenChange,
  onConfirm,
}: MarkBoughtDialogProps): React.JSX.Element {
  const copy = promotionsCopy[language];
  const [price, setPrice] = useState(
    watch?.currentPrice !== null && watch?.currentPrice !== undefined
      ? String(watch.currentPrice)
      : '',
  );

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!watch) return;
    const trimmed = price.trim();
    const parsed = trimmed === '' ? null : Number(trimmed);
    if (parsed !== null && (!Number.isFinite(parsed) || parsed <= 0)) return;
    await onConfirm(watch.id, parsed);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{copy.boughtDialogTitle}</DialogTitle>
          <DialogDescription>{copy.boughtDialogDescription}</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            void handleSubmit(event);
          }}
          className="grid gap-4"
        >
          {watch && <p className="text-sm font-medium">{watch.name}</p>}
          <label className="grid gap-1.5 text-sm font-medium">
            {copy.boughtPriceLabel}
            <Input
              type="number"
              step="0.01"
              min="0.01"
              value={price}
              onChange={(event) => {
                setPrice(event.target.value);
              }}
            />
          </label>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              {copy.cancel}
            </Button>
            <Button type="submit" disabled={isSaving}>
              {isSaving ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {copy.saving}
                </>
              ) : (
                <>
                  <ShoppingBag className="mr-2 h-4 w-4" />
                  {copy.confirmBought}
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
