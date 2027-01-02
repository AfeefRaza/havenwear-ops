import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { useToast } from '../components/Toast'
import { DENIM_WASHES } from '../domain/denim'
import { parseRows } from '../domain/schemas'
import type { BillPrices } from '../domain/supplierBill'
import { assertOnline, errorMessage, supabase } from '../lib/supabase'
import { useWorkspaceId } from '../lib/workspace'

/** Price keys stored in supplier_prices (garment costs come from categories and rules, not from here). */
export const PRICE_KEYS = {
  denim: (washId: string) => `denim:${washId}`,
  denimPrint: 'denim_print',
} as const

const PriceRow = z.object({ key: z.string(), price_pkr: z.coerce.number().nullable() })
const BillRow = z.object({
  run_id: z.string(),
  garment_invoice_pkr: z.coerce.number().nullable(),
  denim_invoice_pkr: z.coerce.number().nullable(),
  print_invoice_pkr: z.coerce.number().nullable(),
})
export type ProductionBill = z.infer<typeof BillRow>

/** Denim and printing prices as the bill needs them; unset prices are null. */
export function useSupplierPrices() {
  const ws = useWorkspaceId()
  return useQuery({
    queryKey: ['supplier-prices', ws],
    queryFn: async (): Promise<BillPrices> => {
      const { data, error } = await supabase.from('supplier_prices').select('key, price_pkr').eq('workspace_id', ws)
      if (error) throw error
      const map = new Map(parseRows(PriceRow, data, 'supplier price').map((r) => [r.key, r.price_pkr]))
      return {
        denim: Object.fromEntries(DENIM_WASHES.map((w) => [w.id, map.get(PRICE_KEYS.denim(w.id)) ?? null])),
        denimPrint: map.get(PRICE_KEYS.denimPrint) ?? null,
      }
    },
    staleTime: 60_000,
  })
}

export function useSaveSupplierPrices() {
  const ws = useWorkspaceId()
  const qc = useQueryClient()
  const toast = useToast()
  return useMutation({
    mutationFn: async (prices: { key: string; price_pkr: number | null }[]) => {
      assertOnline()
      const { error } = await supabase.from('supplier_prices').upsert(prices.map((p) => ({ workspace_id: ws, ...p })), { onConflict: 'workspace_id,key' })
      if (error) throw error
    },
    onSuccess: () => toast({ tone: 'success', message: 'Supplier prices saved' }),
    onError: (e) => toast({ tone: 'error', message: errorMessage(e) }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ['supplier-prices'] }),
  })
}

/** Actual invoices entered for a production batch (null when none entered yet). */
export function useProductionBill(runId: string) {
  return useQuery({
    queryKey: ['production-bill', runId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('production_bills')
        .select('run_id, garment_invoice_pkr, denim_invoice_pkr, print_invoice_pkr')
        .eq('run_id', runId)
        .maybeSingle()
      if (error) throw error
      return data ? parseRows(BillRow, [data], 'invoice')[0]! : null
    },
  })
}

export function useSaveProductionBill() {
  const ws = useWorkspaceId()
  const qc = useQueryClient()
  const toast = useToast()
  return useMutation({
    mutationFn: async (v: Omit<ProductionBill, 'run_id'> & { run_id: string }) => {
      assertOnline()
      const { error } = await supabase.from('production_bills').upsert({ workspace_id: ws, ...v }, { onConflict: 'run_id' })
      if (error) throw error
    },
    onSuccess: () => toast({ tone: 'success', message: 'Invoice amounts saved' }),
    onError: (e) => toast({ tone: 'error', message: errorMessage(e) }),
    onSettled: (_d, _e, v) => {
      void qc.invalidateQueries({ queryKey: ['production-bill', v.run_id] })
      void qc.invalidateQueries({ queryKey: ['production-bills'] })
    },
  })
}

/** Every production batch's invoices — for the Bills tab. */
export function useAllProductionBills() {
  const ws = useWorkspaceId()
  return useQuery({
    queryKey: ['production-bills', ws],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('production_bills')
        .select('run_id, garment_invoice_pkr, denim_invoice_pkr, print_invoice_pkr')
        .eq('workspace_id', ws)
        .range(0, 4999)
      if (error) throw error
      // A plain list: the query cache is saved to the device, where a Map would not survive.
      return parseRows(BillRow, data, 'invoice')
    },
  })
}

const CostLineRow = z.object({
  production_item_id: z.string(),
  status: z.string(),
  qty: z.number(),
  unit_cost_pkr: z.coerce.number(),
})

/** The batch lines that were sent to production, with their cost — for the Bills tab. */
export function useProducedCostLines() {
  const ws = useWorkspaceId()
  return useQuery({
    queryKey: ['produced-cost-lines', ws],
    queryFn: async () => {
      const out: z.infer<typeof CostLineRow>[] = []
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase
          .from('batch_items')
          .select('production_item_id, status, qty, unit_cost_pkr')
          .eq('workspace_id', ws)
          .not('production_item_id', 'is', null)
          .order('id')
          .range(from, from + 999)
        if (error) throw error
        out.push(...parseRows(CostLineRow, data, 'batch line'))
        if (!data || data.length < 1000) return out
      }
    },
  })
}
