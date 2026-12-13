import React from 'react';
import { Loader2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { usePromotionHistory } from '@/hooks/usePromotions';
import { promotionsCopy, type PromotionsLanguage } from '@/i18n/promotions';
import type { PromotionFetchStatus, PromotionWatch } from '@/types/promotion';

interface PromotionHistoryDialogProps {
  watch: PromotionWatch | null;
  open: boolean;
  language: PromotionsLanguage;
  onOpenChange: (open: boolean) => void;
}

function formatCurrency(value: number, language: PromotionsLanguage): string {
  return new Intl.NumberFormat(language === 'pt' ? 'pt-BR' : 'en-US', {
    style: 'currency',
    currency: 'BRL',
  }).format(value);
}

function formatDateTime(iso: string, language: PromotionsLanguage): string {
  return new Intl.DateTimeFormat(language === 'pt' ? 'pt-BR' : 'en-US', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(iso));
}

function statusBadgeVariant(
  status: PromotionFetchStatus,
): 'default' | 'secondary' | 'destructive' | 'outline' {
  if (status === 'OK') return 'default';
  if (status === 'BLOCKED' || status === 'ERROR') return 'destructive';
  return 'secondary';
}

export function PromotionHistoryDialog({
  watch,
  open,
  language,
  onOpenChange,
}: PromotionHistoryDialogProps): React.JSX.Element {
  const copy = promotionsCopy[language];
  const { data: checks, isLoading } = usePromotionHistory(open && watch ? watch.id : null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{copy.historyDialogTitle}</DialogTitle>
          {watch && (
            <DialogDescription className="truncate">
              {watch.name} — {copy.targetLabel}: {formatCurrency(watch.targetPrice, language)}
              {watch.lowestPrice !== null
                ? ` · ${copy.lowestLabel}: ${formatCurrency(watch.lowestPrice, language)}`
                : ''}
            </DialogDescription>
          )}
        </DialogHeader>

        {isLoading ? (
          <div className="flex items-center justify-center py-8 text-sm text-muted-foreground">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            {copy.loading}
          </div>
        ) : !checks || checks.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{copy.historyEmpty}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">{copy.historyDate}</th>
                  <th className="py-2 pr-3 font-medium">{copy.historyPrice}</th>
                  <th className="py-2 pr-3 font-medium">{copy.historyStatus}</th>
                  <th className="py-2 pr-3 font-medium">{copy.historyProvider}</th>
                  <th className="py-2 font-medium">{copy.historyDetails}</th>
                </tr>
              </thead>
              <tbody>
                {checks.map((check) => (
                  <tr key={check.id} className="border-b last:border-b-0">
                    <td className="whitespace-nowrap py-2 pr-3 text-xs text-muted-foreground">
                      {formatDateTime(check.checkedAt, language)}
                    </td>
                    <td className="whitespace-nowrap py-2 pr-3 font-medium">
                      {check.price !== null
                        ? formatCurrency(check.price, language)
                        : copy.unavailable}
                    </td>
                    <td className="whitespace-nowrap py-2 pr-3">
                      <Badge variant={statusBadgeVariant(check.status)}>
                        {copy.fetchStatuses[check.status]}
                      </Badge>
                    </td>
                    <td className="whitespace-nowrap py-2 pr-3 text-xs text-muted-foreground">
                      {check.provider}
                    </td>
                    <td className="py-2 text-xs text-muted-foreground">
                      {check.errorMessage ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
