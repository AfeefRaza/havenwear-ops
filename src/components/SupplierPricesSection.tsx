import { useState } from 'react'
import { Link } from 'react-router-dom'
import { PRICE_KEYS, useSaveSupplierPrices, useSupplierPrices } from '../data/supplierBill'
import { DENIM_WASHES, washLabel } from '../domain/denim'
import type { BillPrices } from '../domain/supplierBill'
import { useOnline } from '../lib/hooks'
import { Button, Card, SectionTitle, TextField } from './ui'

/** Settings → Supplier bill prices: denim supplier price per wash and the printing charge on graphic denim. */
export function SupplierPricesSection({ isOwner }: { isOwner: boolean }) {
  const prices = useSupplierPrices()
  return (
    <>
      <SectionTitle>Supplier bill prices</SectionTitle>
      {prices.data ? <PricesForm key={JSON.stringify(prices.data)} initial={prices.data} isOwner={isOwner} /> : <Card className="text-sm text-muted">Loading…</Card>}
    </>
  )
}

function PricesForm({ initial, isOwner }: { initial: BillPrices; isOwner: boolean }) {
  const save = useSaveSupplierPrices()
  const online = useOnline()
  const str = (n: number | null | undefined) => (n != null ? String(n) : '')
  const [form, setForm] = useState<Record<string, string>>(() => ({
    ...Object.fromEntries(DENIM_WASHES.map((w) => [PRICE_KEYS.denim(w.id), str(initial.denim[w.id])])),
    [PRICE_KEYS.denimPrint]: str(initial.denimPrint),
  }))
  const parse = (s: string) => {
    const t = s.replace(/,/g, '').trim()
    if (!t) return null
    const n = Number(t)
    return Number.isFinite(n) && n >= 0 && n <= 1_000_000 ? Math.round(n * 100) / 100 : NaN
  }
  const parsed = Object.entries(form).map(([key, v]) => ({ key, price_pkr: parse(v) }))
  const invalid = parsed.some((p) => p.price_pkr != null && Number.isNaN(p.price_pkr))
  const field = (key: string, label: string) => (
    <TextField
      key={key}
      label={label}
      inputMode="decimal"
      placeholder="Not set"
      value={form[key] ?? ''}
      disabled={!isOwner}
      onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
      error={Number.isNaN(parse(form[key] ?? '')) ? 'Enter an amount like 1100' : undefined}
    />
  )
  return (
    <Card className="flex flex-col gap-3">
      <p className="text-xs text-muted">
        Used by the <strong>Expected supplier bill</strong> on each production batch. Leave a price empty if you don't know it — the bill then shows it as
        missing instead of guessing. Garment costs come from{' '}
        <Link to="/more/rules" className="font-semibold text-info underline-offset-2 hover:underline">
          Categories &amp; Rules
        </Link>
        .
      </p>
      <div className="text-xs font-semibold uppercase tracking-wide text-muted">Denim supplier, price per pair (PKR)</div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{DENIM_WASHES.map((w) => field(PRICE_KEYS.denim(w.id), washLabel(w)))}</div>
      {field(PRICE_KEYS.denimPrint, 'Printing on graphic denim, per piece (PKR)')}
      <Button disabled={!online || !isOwner || invalid} loading={save.isPending} onClick={() => save.mutate(parsed.map((p) => ({ key: p.key, price_pkr: p.price_pkr as number | null })))}>
        Save prices
      </Button>
      {!isOwner && <p className="text-xs text-muted">Only the workspace owner can change these.</p>}
    </Card>
  )
}
