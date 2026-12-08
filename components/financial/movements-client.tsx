'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import type { OperationalExpense, AnimalPurchase, AnimalSale, FeedStock, HealthRecord, Animal } from '@/types'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { FormActions } from '@/components/ui/form-actions'
import { toast } from 'sonner'
import { Plus, Trash2, Pencil } from 'lucide-react'
import { toTitleCase } from '@/lib/utils'
import { DataCard } from '@/components/ui/data-card'
import { EmptyState } from '@/components/ui/empty-state'
import { CardList, RecordCard } from '@/components/ui/record-card'
import { MobileActionBar } from '@/components/layout/page-header'
import { formatDate, formatCurrency, formatNumber, expenseCategoryLabel, healthTypeLabel, parseBRL, formatBRL, animalCategory, SALE_REASONS } from '@/lib/helpers'
import type { Invested } from '@/lib/investment'
import Link from 'next/link'
import { monthOf, sameDayIn, fixedDates, sumExpensesInRange, todaySP, monthLabelPt } from '@/lib/fixed-expenses'
import type { IfagPrices } from '@/lib/market-reference'
import { saleArroba, ARROBA_BASIS, DEFAULT_BASIS, type ArrobaBasis, type SaleArroba, type SaleRef } from '@/lib/sale-arroba'

const today = todaySP()

export type SaleDraft = {
  animal_ids: string[]
  buyer_name: string
  sale_price: number | null
  weight: number | null
  price_per_arroba: number | null
  arroba_basis: ArrobaBasis
  notes: string
}

/** Nome do animal para o cartão: nome, senão código. */
const animalLabel = (a: any) => a?.name || a?.code || 'animal não informado'

export function ExpensesClient({
  initialExpenses,
  initialPurchases,
  initialSales,
  initialFeedStock,
  initialHealthRecords,
  initialAnimals,
  invested,
  farmId,
  ifag = null,
  initialTab = 'expenses',
  saleDraft = null,
}: {
  initialExpenses: OperationalExpense[]
  initialPurchases: (AnimalPurchase & { animal?: any })[]
  initialSales: (AnimalSale & { animal?: any })[]
  initialFeedStock: FeedStock[]
  initialHealthRecords: (HealthRecord & { animal?: any })[]
  initialAnimals: Pick<Animal, 'id' | 'code' | 'name' | 'species' | 'sex' | 'birth_date' | 'breed' | 'is_breeder' | 'is_fat'>[]
  invested: Record<string, Invested>
  farmId: string
  ifag?: IfagPrices | null
  initialTab?: string
  /** Venda vinda de "Fechar com esta" (Ofertas recebidas): formulário aberto e preenchido, nada gravado. */
  saleDraft?: SaleDraft | null
}) {
  const router = useRouter()
  const supabase = createClient()
  const [expenses, setExpenses] = useState(initialExpenses)
  const [purchases, setPurchases] = useState(initialPurchases)
  const [sales, setSales] = useState(initialSales)
  const feedStock = initialFeedStock
  const healthRecords = initialHealthRecords

  const [tab, setTab] = useState(initialTab)
  const [expDialog, setExpDialog] = useState(false)
  const [saleDialog, setSaleDialog] = useState(!!saleDraft)
  // null = closed | string (uuid) = editing that id
  const [purchaseDialog, setPurchaseDialog] = useState<string | null>(null)
  const [saleEditDialog, setSaleEditDialog] = useState<string | null>(null)
  const [expEditDialog, setExpEditDialog] = useState<string | null>(null)
  const [delConfirm, setDelConfirm] = useState<{ type: string; id: string } | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [expLoading, setExpLoading] = useState(false)
  const [saleLoading, setSaleLoading] = useState(false)
  const [saleSearch, setSaleSearch] = useState('')
  const [purchaseLoading, setPurchaseLoading] = useState(false)
  const [saleEditLoading, setSaleEditLoading] = useState(false)
  const [expEditLoading, setExpEditLoading] = useState(false)

  // Nova despesa abre sempre sem categoria: guardar a anterior levava a lançar na categoria errada (Tião, teste de 11/11/2026).
  const emptyExpense = () => ({ category: '', date: today, amount: '', description: '', notes: '', fixed: false, since: monthOf(today) })
  const [expForm, setExpForm] = useState(emptyExpense)
  const openNewExpense = () => { setExpForm(emptyExpense()); setExpDialog(true) }
  const [stopConfirm, setStopConfirm] = useState<OperationalExpense | null>(null)
  const [stopping, setStopping] = useState(false)
  const [saleForm, setSaleForm] = useState(() => saleDraft
    ? {
        animal_ids: saleDraft.animal_ids, buyer_name: saleDraft.buyer_name, sale_date: today,
        sale_price: saleDraft.sale_price != null ? formatBRL(saleDraft.sale_price) : '',
        weight_kg: saleDraft.weight != null ? String(saleDraft.weight) : '',
        price_per_kg: saleDraft.price_per_arroba != null ? formatBRL(saleDraft.price_per_arroba) : '',
        sale_type: 'venda', sale_reason: '', arroba_basis: saleDraft.arroba_basis, notes: saleDraft.notes,
      }
    : { animal_ids: [] as string[], buyer_name: '', sale_date: today, sale_price: '', weight_kg: '', price_per_kg: '', sale_type: 'venda', sale_reason: '', arroba_basis: DEFAULT_BASIS as ArrobaBasis, notes: '' })
  const [purchaseForm, setPurchaseForm] = useState({
    seller_name: '',
    purchase_date: today,
    purchase_price: '',
    weight_kg: '',
    notes: '',
  })
  const [saleEditForm, setSaleEditForm] = useState({ sale_date: today, sale_price: '', weight_kg: '', price_per_kg: '', buyer_name: '', sale_type: 'venda', sale_reason: '', arroba_basis: DEFAULT_BASIS as ArrobaBasis })
  const [expEditForm, setExpEditForm] = useState({ category: 'mao_de_obra', date: today, amount: '', description: '' })

  const editingPurchase = purchaseDialog ? purchases.find(p => p.id === purchaseDialog) : null
  const editingSale = saleEditDialog ? sales.find(s => s.id === saleEditDialog) : null
  const editingExpense = expEditDialog ? expenses.find(e => e.id === expEditDialog) : null

  function openEditPurchase(p: AnimalPurchase & { animal?: any }) {
    setPurchaseForm({
      seller_name: p.seller_name ?? '',
      purchase_date: p.purchase_date,
      purchase_price: p.purchase_price > 0 ? formatBRL(p.purchase_price) : '',
      weight_kg: p.weight_kg ? String(p.weight_kg) : '',
      notes: p.notes ?? '',
    })
    setPurchaseDialog(p.id)
  }

  function openEditSale(s: AnimalSale & { animal?: any }) {
    setSaleEditForm({
      sale_date: s.sale_date,
      sale_price: s.sale_price > 0 ? formatBRL(s.sale_price) : '',
      weight_kg: s.weight_kg ? String(s.weight_kg) : '',
      price_per_kg: s.price_per_kg ? formatBRL(s.price_per_kg) : '',
      buyer_name: s.buyer_name ?? '',
      sale_type: s.sale_type,
      sale_reason: s.sale_reason ?? '',
      arroba_basis: s.arroba_basis ?? DEFAULT_BASIS,
    })
    setSaleEditDialog(s.id)
  }

  function openEditExpense(exp: OperationalExpense) {
    setExpEditForm({
      category: exp.category,
      date: exp.date,
      amount: exp.amount > 0 ? formatBRL(exp.amount) : '',
      description: exp.description,
    })
    setExpEditDialog(exp.id)
  }

  async function saveExpense(e: React.FormEvent) {
    e.preventDefault()
    if (!expForm.category) return toast.error('Escolha a categoria da despesa')
    if (!expForm.description || !expForm.amount) return toast.error('Preencha todos os campos obrigatórios')
    setExpLoading(true)
    // Fixa: uma linha só, que vale todo mês a partir do primeiro pagamento (decisão de 11/11/2026).
    const date = expForm.fixed ? sameDayIn(expForm.since, Number(expForm.date.slice(8, 10))) : expForm.date
    const { data, error } = await supabase.from('operational_expenses').insert({
      farm_id: farmId,
      category: expForm.category,
      date,
      amount: parseBRL(expForm.amount) ?? 0,
      description: expForm.description,
      notes: expForm.notes || null,
      is_fixed: expForm.fixed,
    }).select().single()
    if (error) toast.error('Erro: ' + error.message)
    else {
      setExpenses(prev => [data, ...prev].sort((a, b) => b.date.localeCompare(a.date)))
      setExpDialog(false)
      setExpForm(emptyExpense())
      toast.success(expForm.fixed ? 'Despesa fixa registrada! Ela conta todo mês sozinha.' : 'Despesa registrada!')
      router.refresh()
    }
    setExpLoading(false)
  }

  const todayLocal = todaySP()
  const isRunning = (e: OperationalExpense) => !!e.is_fixed && (!e.fixed_until || monthOf(e.fixed_until) > monthOf(todayLocal))
  const fixedMonths = expForm.fixed ? fixedDates({ date: sameDayIn(expForm.since, 1), amount: 0, is_fixed: true }, todayLocal).length : 0

  /** Para a despesa fixa: o mês atual ainda conta, os próximos não. */
  async function stopFixed() {
    if (!stopConfirm) return
    setStopping(true)
    // Conta até o fim deste mês (o pagamento deste mês entra mesmo se o dia ainda não chegou).
    const until = sameDayIn(monthOf(todayLocal), 31)
    const { error } = await supabase.from('operational_expenses').update({ fixed_until: until }).eq('id', stopConfirm.id)
    if (error) toast.error('Erro: ' + error.message)
    else {
      setExpenses(prev => prev.map(e => (e.id === stopConfirm.id ? { ...e, fixed_until: until } : e)))
      toast.success('Despesa fixa parada. Os meses que passaram continuam contando.')
      setStopConfirm(null)
      router.refresh()
    }
    setStopping(false)
  }

  function openNewSale() {
    setSaleForm({ animal_ids: [], buyer_name: '', sale_date: today, sale_price: '', weight_kg: '', price_per_kg: '', sale_type: 'venda', sale_reason: '', arroba_basis: DEFAULT_BASIS as ArrobaBasis, notes: '' })
    setSaleDialog(true)
  }

  async function saveSale(e: React.FormEvent) {
    e.preventDefault()
    const ids = saleForm.animal_ids
    if (ids.length === 0) return toast.error('Selecione pelo menos um animal')
    const total = parseBRL(saleForm.sale_price) ?? 0
    if (total <= 0) return toast.error('Informe o valor da venda')
    setSaleLoading(true)
    // Venda de vários animais juntos: o valor total é dividido igualmente entre eles.
    const each = Math.round((total / ids.length) * 100) / 100
    const rows = ids.map((animal_id, i) => ({
      farm_id: farmId,
      animal_id,
      buyer_name: saleForm.buyer_name || null,
      sale_date: saleForm.sale_date,
      sale_price: i === ids.length - 1 ? Math.round((total - each * (ids.length - 1)) * 100) / 100 : each,
      weight_kg: saleForm.weight_kg ? parseInt(saleForm.weight_kg, 10) : null,
      // Sem preço por @ digitado, guarda a conta (valor total ÷ peso do lote) para a tabela mostrar o R$ por @.
      price_per_kg: perArrobaOf(saleForm.price_per_kg, total, saleForm.weight_kg),
      sale_type: saleForm.sale_type,
      sale_reason: saleForm.sale_reason || null,
      arroba_basis: saleForm.arroba_basis,
      notes: saleForm.notes || null,
    }))
    const { data, error } = await supabase.from('animal_sales').insert(rows).select('*, animal:animal_id(code, name, species, sex, birth_date, breed, is_breeder, is_fat)')

    if (error) { toast.error('Erro: ' + error.message); setSaleLoading(false); return }

    const newStatus = saleForm.sale_type === 'abate' ? 'abatido' : 'vendido'
    await supabase.from('animals').update({ status: newStatus }).in('id', ids).eq('farm_id', farmId)
    setSales(prev => [...(data ?? []), ...prev])
    setSaleDialog(false)
    toast.success(ids.length > 1 ? `Venda de ${ids.length} animais registrada.` : 'Venda registrada! Status do animal atualizado.')
    router.refresh()
    setSaleLoading(false)
  }

  async function updatePurchase(e: React.FormEvent) {
    e.preventDefault()
    if (!purchaseDialog) return
    setPurchaseLoading(true)
    const { data, error } = await supabase.from('animal_purchases').update({
      seller_name: purchaseForm.seller_name || null,
      purchase_date: purchaseForm.purchase_date,
      purchase_price: parseBRL(purchaseForm.purchase_price) ?? 0,
      weight_kg: purchaseForm.weight_kg ? parseInt(purchaseForm.weight_kg, 10) : null,
      notes: purchaseForm.notes || null,
    }).eq('id', purchaseDialog).eq('farm_id', farmId).select('*, animal:animal_id(code, name)').single()
    if (error) toast.error('Erro: ' + error.message)
    else {
      setPurchases(prev => prev.map(p => p.id === purchaseDialog ? data : p))
      setPurchaseDialog(null)
      toast.success('Compra atualizada!')
      router.refresh()
    }
    setPurchaseLoading(false)
  }

  async function updateSale(e: React.FormEvent) {
    e.preventDefault()
    if (!saleEditDialog) return
    setSaleEditLoading(true)
    const { data, error } = await supabase.from('animal_sales').update({
      sale_date: saleEditForm.sale_date,
      sale_price: parseBRL(saleEditForm.sale_price) ?? 0,
      weight_kg: saleEditForm.weight_kg ? parseInt(saleEditForm.weight_kg, 10) : null,
      price_per_kg: parseBRL(saleEditForm.price_per_kg),
      buyer_name: saleEditForm.buyer_name || null,
      sale_type: saleEditForm.sale_type,
      sale_reason: saleEditForm.sale_reason || null,
      arroba_basis: saleEditForm.arroba_basis,
    }).eq('id', saleEditDialog).eq('farm_id', farmId).select('*, animal:animal_id(code, name, species, sex, birth_date, breed, is_breeder, is_fat)').single()
    if (error) toast.error('Erro: ' + error.message)
    else {
      setSales(prev => prev.map(s => s.id === saleEditDialog ? data : s))
      setSaleEditDialog(null)
      toast.success('Venda atualizada!')
      router.refresh()
    }
    setSaleEditLoading(false)
  }

  async function updateExpense(e: React.FormEvent) {
    e.preventDefault()
    if (!expEditDialog) return
    setExpEditLoading(true)
    const { data, error } = await supabase.from('operational_expenses').update({
      category: expEditForm.category,
      date: expEditForm.date,
      amount: parseBRL(expEditForm.amount) ?? 0,
      description: expEditForm.description,
    }).eq('id', expEditDialog).eq('farm_id', farmId).select().single()
    if (error) toast.error('Erro: ' + error.message)
    else {
      setExpenses(prev => prev.map(ex => ex.id === expEditDialog ? data : ex))
      setExpEditDialog(null)
      toast.success('Despesa atualizada!')
      router.refresh()
    }
    setExpEditLoading(false)
  }

  async function handleDelete() {
    if (!delConfirm) return
    setDeleting(true)
    let error
    if (delConfirm.type === 'expense') {
      ;({ error } = await supabase.from('operational_expenses').delete().eq('id', delConfirm.id))
      if (!error) setExpenses(prev => prev.filter(e => e.id !== delConfirm.id))
    } else if (delConfirm.type === 'sale') {
      ;({ error } = await supabase.from('animal_sales').delete().eq('id', delConfirm.id))
      if (!error) setSales(prev => prev.filter(s => s.id !== delConfirm.id))
    } else {
      ;({ error } = await supabase.from('animal_purchases').delete().eq('id', delConfirm.id))
      if (!error) setPurchases(prev => prev.filter(p => p.id !== delConfirm.id))
    }
    if (error) toast.error('Erro ao excluir')
    else { toast.success('Excluído com sucesso'); router.refresh() }
    setDeleting(false)
    setDelConfirm(null)
  }

  return (
    <div className="pb-24 md:pb-0">
      <Tabs value={tab} onValueChange={v => setTab(String(v))}>
        <TabsList className="mb-4 flex-wrap h-auto">
          <TabsTrigger value="expenses">Despesas ({expenses.length})</TabsTrigger>
          <TabsTrigger value="sales">Vendas ({sales.length})</TabsTrigger>
          <TabsTrigger value="purchases">Compras ({purchases.length})</TabsTrigger>
          <TabsTrigger value="feeding">Alimentação ({feedStock.length})</TabsTrigger>
          <TabsTrigger value="health">Saúde ({healthRecords.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="expenses">
          <div className="flex justify-between items-center mb-4">
            <p className="text-sm text-muted-foreground">
              Total: {formatCurrency(sumExpensesInRange(expenses, '0000-01-01', todayLocal, todayLocal))}
            </p>
            <Button onClick={openNewExpense} className="gap-2 hidden md:inline-flex"><Plus className="h-4 w-4" /> Nova Despesa</Button>
          </div>
          <CardList empty="Nenhuma despesa">
            {expenses.map(e => (
              <RecordCard
                key={e.id}
                title={e.description}
                subtitle={e.is_fixed
                  ? <>Todo mês desde {monthLabelPt(e.date)}{isRunning(e) ? '' : `, parou em ${monthLabelPt(e.fixed_until!)}`}</>
                  : formatDate(e.date)}
                amount={<>{formatCurrency(e.amount)}{e.is_fixed && <span className="font-normal text-xs"> por mês</span>}</>}
                amountClassName="text-red-700"
                footer={<Badge variant="outline">{expenseCategoryLabel(e.category)}</Badge>}
                extraActions={isRunning(e) && <Button variant="outline" className="h-11 mr-auto" onClick={() => setStopConfirm(e)}>Parar</Button>}
                onEdit={() => openEditExpense(e)}
                onDelete={() => setDelConfirm({ type: 'expense', id: e.id })}
              />
            ))}
          </CardList>
          <DataCard className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data</TableHead>
                  <TableHead>Categoria</TableHead>
                  <TableHead>Descrição</TableHead>
                  <TableHead>Valor</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {expenses.length === 0 && <EmptyState colSpan={5} message="Nenhuma despesa" />}
                {expenses.map(e => (
                  <TableRow key={e.id}>
                    <TableCell>{formatDate(e.date)}</TableCell>
                    <TableCell><Badge variant="outline">{expenseCategoryLabel(e.category)}</Badge></TableCell>
                    <TableCell>
                      {e.description}
                      {e.is_fixed && (
                        <span className="block text-xs text-muted-foreground">
                          Todo mês desde {monthLabelPt(e.date)}{isRunning(e) ? '' : `, parou em ${monthLabelPt(e.fixed_until!)}`}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="font-semibold text-red-600 whitespace-nowrap">{formatCurrency(e.amount)}{e.is_fixed && <span className="font-normal text-xs"> por mês</span>}</TableCell>
                    <TableCell><div className="flex justify-end gap-1">{isRunning(e) && <Button size="sm" variant="outline" className="h-9" onClick={() => setStopConfirm(e)}>Parar</Button>}<Button size="icon" variant="ghost" onClick={() => openEditExpense(e)}><Pencil className="h-4 w-4" /></Button><Button size="icon" variant="ghost" className="text-destructive" onClick={() => setDelConfirm({ type: 'expense', id: e.id })}><Trash2 className="h-4 w-4" /></Button></div></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </DataCard>
        </TabsContent>

        <TabsContent value="sales">
          <div className="flex justify-between items-center mb-4">
            <p className="text-sm text-muted-foreground">Total: {formatCurrency(sales.reduce((s, r) => s + r.sale_price, 0))}</p>
            <div className="hidden md:flex gap-2">
              <Link href="/app/financial/offers"><Button variant="outline">Comparar ofertas</Button></Link>
              <Button onClick={openNewSale} className="gap-2"><Plus className="h-4 w-4" /> Registrar Venda</Button>
            </div>
          </div>
          <CardList empty="Nenhuma venda">
            {sales.map(s => (
              <RecordCard
                key={s.id}
                title={animalLabel(s.animal)}
                titleNote={(s.animal as any)?.name ? (s.animal as any)?.code : undefined}
                subtitle={<>{formatDate(s.sale_date)}{s.buyer_name ? `, para ${s.buyer_name}` : ''}</>}
                amount={formatCurrency(s.sale_price)}
                amountClassName="text-green-700"
                fields={[
                  { label: 'Tipo', value: <span className="capitalize">{s.sale_type}</span> },
                  ...(s.sale_reason ? [{ label: 'Motivo', value: SALE_REASONS[s.sale_reason] ?? s.sale_reason }] : []),
                  ...(s.weight_kg != null ? [{ label: 'Peso', value: `${s.weight_kg}\u00a0@` }] : []),
                  ...arrobaFields(saleArroba(s, s.animal, ifag)),
                  ...(invested[s.animal_id]?.total ? [{ label: 'Lucro', value: <span className={s.sale_price - invested[s.animal_id].total >= 0 ? 'text-green-700' : 'text-red-700'}>{formatCurrency(s.sale_price - invested[s.animal_id].total)}</span> }] : []),
                ]}
                onEdit={() => openEditSale(s)}
                onDelete={() => setDelConfirm({ type: 'sale', id: s.id })}
              />
            ))}
          </CardList>
          <DataCard className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data</TableHead>
                  <TableHead>Animal</TableHead>
                  <TableHead>Comprador</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Peso (@)</TableHead>
                  <TableHead>R$ por @</TableHead>
                  <TableHead>Valor</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sales.length === 0 && <EmptyState colSpan={8} message="Nenhuma venda" />}
                {sales.map(s => (
                  <TableRow key={s.id}>
                    <TableCell>{formatDate(s.sale_date)}</TableCell>
                    <TableCell>
                      <div>
                        <Link href={`/app/animals/${s.animal_id}`} className="font-mono font-semibold text-sm text-primary hover:underline">
                          {(s.animal as any)?.code ?? 'Sem código'}
                        </Link>
                        {(s.animal as any)?.name && <span className="text-xs text-gray-500 block">{(s.animal as any)?.name}</span>}
                      </div>
                    </TableCell>
                    <TableCell>{s.buyer_name ?? ''}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="capitalize">{s.sale_type}</Badge>
                      {s.sale_reason && <span className="block text-xs text-muted-foreground mt-0.5">{SALE_REASONS[s.sale_reason] ?? s.sale_reason}</span>}
                    </TableCell>
                    <TableCell>{s.weight_kg != null ? `${s.weight_kg} @` : ''}</TableCell>
                    <TableCell><ArrobaCell a={saleArroba(s, s.animal, ifag)} onEdit={() => openEditSale(s)} /></TableCell>
                    <TableCell className="font-semibold text-green-600">{formatCurrency(s.sale_price)}</TableCell>
                    <TableCell><div className="flex justify-end gap-1"><Button size="icon" variant="ghost" onClick={() => openEditSale(s)}><Pencil className="h-4 w-4" /></Button><Button size="icon" variant="ghost" className="text-destructive" onClick={() => setDelConfirm({ type: 'sale', id: s.id })}><Trash2 className="h-4 w-4" /></Button></div></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </DataCard>
        </TabsContent>

        <TabsContent value="purchases">
          <div className="mb-4">
            <p className="text-sm text-muted-foreground">Total: {formatCurrency(purchases.reduce((s, p) => s + p.purchase_price, 0))}</p>
          </div>
          <CardList empty="Nenhuma compra">
            {purchases.map(p => (
              <RecordCard
                key={p.id}
                title={animalLabel(p.animal)}
                titleNote={(p.animal as any)?.name ? (p.animal as any)?.code : undefined}
                subtitle={<>{formatDate(p.purchase_date)}{p.seller_name ? `, de ${p.seller_name}` : ''}</>}
                amount={p.purchase_price > 0 ? formatCurrency(p.purchase_price) : 'sem preço'}
                amountClassName={p.purchase_price > 0 ? 'text-red-700' : 'text-amber-700'}
                fields={p.weight_kg != null ? [{ label: 'Peso', value: `${p.weight_kg}\u00a0@` }] : undefined}
                onEdit={() => openEditPurchase(p)}
                onDelete={() => setDelConfirm({ type: 'purchase', id: p.id })}
              />
            ))}
          </CardList>
          <DataCard className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data</TableHead>
                  <TableHead>Animal</TableHead>
                  <TableHead>Vendedor</TableHead>
                  <TableHead>Peso (@)</TableHead>
                  <TableHead>Valor</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {purchases.length === 0 && <EmptyState colSpan={6} message="Nenhuma compra" />}
                {purchases.map(p => (
                  <TableRow key={p.id}>
                    <TableCell>{formatDate(p.purchase_date)}</TableCell>
                    <TableCell>
                      <div>
                        <Link href={`/app/animals/${p.animal_id}`} className="font-mono font-semibold text-sm text-primary hover:underline">
                          {(p.animal as any)?.code ?? 'sem código'}
                        </Link>
                        {(p.animal as any)?.name && <span className="text-xs text-gray-500 block">{(p.animal as any)?.name}</span>}
                      </div>
                    </TableCell>
                    <TableCell>{p.seller_name || 'não informado'}</TableCell>
                    <TableCell>{p.weight_kg != null ? `${p.weight_kg} @` : 'não pesado'}</TableCell>
                    <TableCell className="font-semibold text-red-600">{formatCurrency(p.purchase_price)}</TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button size="icon" variant="ghost" onClick={() => openEditPurchase(p)}><Pencil className="h-4 w-4" /></Button>
                        <Button size="icon" variant="ghost" className="text-destructive" onClick={() => setDelConfirm({ type: 'purchase', id: p.id })}><Trash2 className="h-4 w-4" /></Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </DataCard>
        </TabsContent>

        <TabsContent value="feeding">
          <div className="flex justify-between items-center mb-4">
            <p className="text-sm text-muted-foreground">
              Total: {formatCurrency(feedStock.reduce((s, r) => s + (r.total_cost ?? 0), 0))}
              {' '}· Entradas de estoque lançadas em <Link href="/app/feeding" className="text-primary hover:underline">Alimentação</Link>
            </p>
          </div>
          <CardList empty="Nenhuma compra de alimentação registrada">
            {feedStock.map(r => (
              <RecordCard
                key={r.id}
                title={r.product_name}
                subtitle={r.purchase_date ? formatDate(r.purchase_date) : 'sem data'}
                amount={formatCurrency(r.total_cost ?? 0)}
                amountClassName="text-red-700"
                fields={[
                  { label: 'Quantidade', value: `${formatNumber(r.current_quantity)}\u00a0${r.unit}` },
                  { label: 'Preço', value: `${formatCurrency(r.cost_per_unit)}/${r.unit}` },
                ]}
              />
            ))}
          </CardList>
          <DataCard className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data da Compra</TableHead>
                  <TableHead>Produto</TableHead>
                  <TableHead>Quantidade</TableHead>
                  <TableHead>Custo/Unid.</TableHead>
                  <TableHead>Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {feedStock.length === 0 && <EmptyState colSpan={5} message="Nenhuma entrada de estoque registrada" />}
                {feedStock.map(r => (
                  <TableRow key={r.id}>
                    <TableCell>{r.purchase_date ? formatDate(r.purchase_date) : 'sem data'}</TableCell>
                    <TableCell>{r.product_name}</TableCell>
                    <TableCell>{formatNumber(r.current_quantity)} {r.unit}</TableCell>
                    <TableCell>{formatCurrency(r.cost_per_unit)}/{r.unit}</TableCell>
                    <TableCell className="font-semibold text-red-600">{formatCurrency(r.total_cost ?? 0)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </DataCard>
        </TabsContent>

        <TabsContent value="health">
          <div className="flex justify-between items-center mb-4">
            <p className="text-sm text-muted-foreground">
              Total: {formatCurrency(healthRecords.reduce((s, r) => s + (r.cost ?? 0), 0))}
              {' '}· Registros lançados em <Link href="/app/health" className="text-primary hover:underline">Saúde</Link>
            </p>
          </div>
          <CardList empty="Nenhum registro de saúde com custo">
            {healthRecords.map(r => (
              <RecordCard
                key={r.id}
                title={r.product_name}
                subtitle={<>{healthTypeLabel(r.type)}, {animalLabel(r.animal)}, {formatDate(r.application_date)}</>}
                amount={formatCurrency(r.cost)}
                amountClassName="text-red-700"
              />
            ))}
          </CardList>
          <DataCard className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data</TableHead>
                  <TableHead>Animal</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Produto / Procedimento</TableHead>
                  <TableHead>Custo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {healthRecords.length === 0 && <EmptyState colSpan={5} message="Nenhum registro de saúde com custo" />}
                {healthRecords.map(r => (
                  <TableRow key={r.id}>
                    <TableCell>{formatDate(r.application_date)}</TableCell>
                    <TableCell>
                      <div>
                        <Link href={`/app/animals/${r.animal_id}`} className="font-mono font-semibold text-sm text-primary hover:underline">
                          {(r.animal as any)?.code ?? 'sem código'}
                        </Link>
                        {(r.animal as any)?.name && <span className="text-xs text-gray-500 block">{(r.animal as any)?.name}</span>}
                      </div>
                    </TableCell>
                    <TableCell><Badge variant="outline">{healthTypeLabel(r.type)}</Badge></TableCell>
                    <TableCell>{r.product_name}</TableCell>
                    <TableCell className="font-semibold text-red-600">{formatCurrency(r.cost)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </DataCard>
        </TabsContent>
      </Tabs>

      {(tab === 'expenses' || tab === 'sales') && (
        <MobileActionBar>
          {tab === 'expenses'
            ? <Button className="h-12 w-full gap-2 text-base" onClick={openNewExpense}><Plus className="h-5 w-5" /> Nova despesa</Button>
            : (
              <div className="grid grid-cols-2 gap-2">
                <Link href="/app/financial/offers"><Button variant="outline" className="h-12 w-full text-base">Comparar ofertas</Button></Link>
                <Button className="h-12 w-full gap-2 text-base" onClick={openNewSale}><Plus className="h-5 w-5" /> Registrar venda</Button>
              </div>
            )}
        </MobileActionBar>
      )}

      {/* Expense Dialog */}
      <Dialog open={expDialog} onOpenChange={setExpDialog}>
        <DialogContent>
          <DialogHeader><DialogTitle>Nova Despesa Operacional</DialogTitle></DialogHeader>
          <form onSubmit={saveExpense} className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Categoria *</Label>
              <Select value={expForm.category} onValueChange={v => v && setExpForm(p => ({ ...p, category: String(v) }))}>
                <SelectTrigger><SelectValue placeholder="Escolha a categoria" /></SelectTrigger>
                <SelectContent>
                  {['mao_de_obra','maquina','energia','manutencao','transporte','equipamento','veterinario','outro','fora_do_gado'].map(c => (
                    <SelectItem key={c} value={c}>{expenseCategoryLabel(c)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {!expForm.category
                  ? 'Escolha onde o gasto entra: quase tudo conta no custo dos animais.'
                  : expForm.category === 'fora_do_gado'
                  ? 'Não entra no custo dos animais. Ex.: poleiro das galinhas, lavoura para vender, gasto da casa. Lavoura que vira comida do gado (milho, capineira, silagem) conta como gado: escolha outra categoria.'
                  : 'Entra no custo dos animais, dividido pelo tamanho de cada um (vaca conta mais que bezerro). Ex.: caseiro, diesel do trator, energia, limpeza de pasto.'}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>{expForm.fixed ? "Dia do pagamento" : "Data"}</Label>
                <Input type="date" value={expForm.date} onChange={e => setExpForm(p => ({ ...p, date: e.target.value }))} required />
              </div>
              <div className="space-y-2">
                <Label>{expForm.fixed ? 'Valor por mês (R$) *' : 'Valor (R$) *'}</Label>
                <Input type="text" inputMode="decimal" value={expForm.amount}
                  onChange={e => setExpForm(p => ({ ...p, amount: e.target.value }))}
                  onBlur={() => { const n = parseBRL(expForm.amount); if (n !== null) setExpForm(p => ({ ...p, amount: formatBRL(n) })) }}
                  placeholder="0,00" required />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Descrição *</Label>
              <Input value={expForm.description} onChange={e => setExpForm(p => ({ ...p, description: e.target.value }))} placeholder="Ex.: Salário do caseiro" required />
            </div>
            <label className="flex items-start gap-3 rounded-lg border p-3 cursor-pointer">
              <input type="checkbox" className="mt-0.5 h-5 w-5 accent-primary" checked={expForm.fixed}
                onChange={e => setExpForm(p => ({ ...p, fixed: e.target.checked }))} />
              <span>
                <span className="font-medium">Pago todo mês (despesa fixa)</span>
                <span className="block text-xs text-muted-foreground">Salário do caseiro, conta de luz, água. Lança uma vez só: o sistema conta todo mês sozinho, até você tocar em Parar.</span>
              </span>
            </label>
            {expForm.fixed && (
              <div className="space-y-2">
                <Label>Paga desde (mês)</Label>
                <Input type="month" value={expForm.since} max={monthOf(todayLocal)}
                  onChange={e => setExpForm(p => ({ ...p, since: e.target.value || monthOf(p.date) }))} />
                <p className="text-xs text-muted-foreground">
                  {fixedMonths > 1
                    ? `Até hoje já conta ${fixedMonths} meses, e continua contando todo mês. Se o valor mudar, toque em Parar e cadastre o novo valor.`
                    : 'Se já paga há algum tempo, escolha o mês em que começou: o sistema conta os meses que passaram.'}
                </p>
              </div>
            )}
            <FormActions
              onCancel={() => setExpDialog(false)}
              isLoading={expLoading}
            />
          </form>
        </DialogContent>
      </Dialog>

      {/* Sale Dialog */}
      <Dialog open={saleDialog} onOpenChange={setSaleDialog}>
        <DialogContent>
          <DialogHeader><DialogTitle>Registrar Venda / Abate</DialogTitle></DialogHeader>
          <form onSubmit={saveSale} className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Animais vendidos *</Label>
              {initialAnimals.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhum animal ativo cadastrado.</p>
              ) : (
                <>
                  <Input value={saleSearch} onChange={e => setSaleSearch(e.target.value)} placeholder="Buscar por nome, código ou categoria" />
                  <ul className="max-h-56 overflow-y-auto rounded-md border divide-y">
                    {initialAnimals
                      .filter(a => {
                        const q = saleSearch.trim().toLowerCase()
                        return !q || a.code.toLowerCase().includes(q) || (a.name ?? '').toLowerCase().includes(q) || animalCategory(a).toLowerCase().includes(q)
                      })
                      .map(a => {
                        const checked = saleForm.animal_ids.includes(a.id)
                        return (
                          <li key={a.id}>
                            <label className="flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-muted">
                              <input type="checkbox" className="h-4 w-4 accent-primary" checked={checked}
                                onChange={() => setSaleForm(p => ({
                                  ...p,
                                  animal_ids: checked ? p.animal_ids.filter(x => x !== a.id) : [...p.animal_ids, a.id],
                                }))} />
                              <span className="min-w-0 flex-1 truncate">{a.name ?? 'Sem nome'} <span className="font-mono text-xs text-muted-foreground">{a.code}</span></span>
                              <span className="text-xs text-muted-foreground">{animalCategory(a)}</span>
                            </label>
                          </li>
                        )
                      })}
                  </ul>
                  <p className="text-xs text-muted-foreground">{saleForm.animal_ids.length} selecionado(s). Vendeu vários juntos? Marque todos e informe o valor total.</p>
                </>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Tipo</Label>
                <Select value={saleForm.sale_type} onValueChange={v => v && setSaleForm(p => ({ ...p, sale_type: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="venda">Venda</SelectItem>
                    <SelectItem value="abate">Abate</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Data</Label>
                <Input type="date" value={saleForm.sale_date} onChange={e => setSaleForm(p => ({ ...p, sale_date: e.target.value }))} required />
              </div>
              <div className="space-y-2">
                <Label>{saleForm.animal_ids.length > 1 ? 'Valor total (R$) *' : 'Valor (R$) *'}</Label>
                <Input type="text" inputMode="decimal" value={saleForm.sale_price}
                  onChange={e => setSaleForm(p => ({ ...p, sale_price: e.target.value }))}
                  onBlur={() => { const n = parseBRL(saleForm.sale_price); if (n !== null) setSaleForm(p => ({ ...p, sale_price: formatBRL(n) })) }}
                  placeholder="0,00" required />
              </div>
              <div className="space-y-2">
                <Label>{saleForm.animal_ids.length > 1 ? 'Peso total (@)' : 'Peso (@)'}</Label>
                <Input type="number" inputMode="numeric" step="1" min="0" value={saleForm.weight_kg} onChange={e => setSaleForm(p => ({ ...p, weight_kg: e.target.value }))} />
                <p className="text-xs text-muted-foreground">Da balança do comprador. Se não pesou, deixe vazio.</p>
              </div>
              <div className="space-y-2">
                <Label>Preço/@ (R$)</Label>
                <Input type="text" inputMode="decimal" value={saleForm.price_per_kg}
                  onChange={e => setSaleForm(p => ({ ...p, price_per_kg: e.target.value }))}
                  onBlur={() => { const n = parseBRL(saleForm.price_per_kg); if (n !== null) setSaleForm(p => ({ ...p, price_per_kg: formatBRL(n) })) }}
                  placeholder="0,00" />
              </div>
            </div>
            <BasisPicker value={saleForm.arroba_basis} onChange={v => setSaleForm(p => ({ ...p, arroba_basis: v }))} />
            <ArrobaHint a={saleArroba({
              // Valor por animal; o R$ por @ usa o lote todo (valor × animais ÷ peso total).
              sale_price: (parseBRL(saleForm.sale_price) ?? 0) / Math.max(1, saleForm.animal_ids.length),
              sale_date: saleForm.sale_date,
              weight_kg: saleForm.weight_kg ? Number(saleForm.weight_kg) : null,
              price_per_kg: parseBRL(saleForm.price_per_kg),
              arroba_basis: saleForm.arroba_basis,
              animals: Math.max(1, saleForm.animal_ids.length),
            }, initialAnimals.find(x => x.id === saleForm.animal_ids[0]), ifag)} />

            <div className="space-y-2">
              <Label>Motivo da venda</Label>
              <Select value={saleForm.sale_reason} onValueChange={v => setSaleForm(p => ({ ...p, sale_reason: String(v ?? '') }))}>
                <SelectTrigger><SelectValue placeholder="Escolha o motivo" /></SelectTrigger>
                <SelectContent>
                  {Object.entries(SALE_REASONS).map(([k, label]) => <SelectItem key={k} value={k}>{label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {saleForm.animal_ids.length > 0 && (parseBRL(saleForm.sale_price) ?? 0) > 0 && (() => {
              // Vaca vendida por menos do que custou na compra (pedido do Tião): avisa antes de salvar.
              const each = (parseBRL(saleForm.sale_price) ?? 0) / saleForm.animal_ids.length
              const below = saleForm.animal_ids
                .map(id => initialAnimals.find(a => a.id === id))
                .filter((a): a is NonNullable<typeof a> => !!a && a.species === 'bovino' && a.sex === 'F' && (invested[a.id]?.purchase ?? 0) > each)
              if (below.length === 0) return null
              return (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  {below.map(a => `${a.name ?? a.code}: comprada por ${formatCurrency(invested[a.id].purchase)}`).join('; ')}.
                  {' '}Está saindo por menos do que custou na compra.{saleForm.sale_reason !== 'descarte' && ' Se é vaca vazia, velha ou com problema, marque o motivo Descarte.'}
                </div>
              )
            })()}
            {saleForm.animal_ids.length > 0 && (parseBRL(saleForm.sale_price) ?? 0) > 0 && (() => {
              const total = parseBRL(saleForm.sale_price) ?? 0
              const cost = saleForm.animal_ids.reduce((sum, id) => sum + (invested[id]?.total ?? 0), 0)
              const profit = total - cost
              return (
                <div className="rounded-lg bg-muted px-3 py-2 text-sm space-y-0.5">
                  {saleForm.animal_ids.length > 1 && <p>Cada animal: <span className="font-medium tabular-nums">{formatCurrency(total / saleForm.animal_ids.length)}</span></p>}
                  <p>Investido nesses animais: <span className="font-medium tabular-nums">{formatCurrency(cost)}</span></p>
                  <p>Lucro: <span className={`font-semibold tabular-nums ${profit >= 0 ? 'text-green-700' : 'text-red-700'}`}>{formatCurrency(profit)}</span></p>
                  {cost === 0 && <p className="text-xs text-muted-foreground">Sem compra, saúde ou alimentação lançadas: o lucro aparece igual ao valor da venda.</p>}
                </div>
              )
            })()}
            <div className="space-y-2">
              <Label>Comprador</Label>
              <Input value={saleForm.buyer_name}
                onChange={e => setSaleForm(p => ({ ...p, buyer_name: e.target.value }))}
                onBlur={e => setSaleForm(p => ({ ...p, buyer_name: toTitleCase(e.target.value) }))} />
            </div>
            <FormActions
              onCancel={() => setSaleDialog(false)}
              isLoading={saleLoading}
              disabled={saleForm.animal_ids.length === 0}
            />
          </form>
        </DialogContent>
      </Dialog>

      {/* Sale Edit Dialog */}
      <Dialog open={saleEditDialog !== null} onOpenChange={o => !o && setSaleEditDialog(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Editar Venda</DialogTitle></DialogHeader>
          <form onSubmit={updateSale} className="space-y-4 py-2">
            <div className="space-y-1">
              <Label>Animal</Label>
              <p className="text-sm font-mono font-semibold">
                {(editingSale?.animal as any)?.code ?? 'Sem código'}
                {(editingSale?.animal as any)?.name ? ` · ${(editingSale?.animal as any)?.name}` : ''}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Tipo</Label>
                <Select value={saleEditForm.sale_type} onValueChange={v => v && setSaleEditForm(p => ({ ...p, sale_type: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="venda">Venda</SelectItem>
                    <SelectItem value="abate">Abate</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Data</Label>
                <Input type="date" value={saleEditForm.sale_date} onChange={e => setSaleEditForm(p => ({ ...p, sale_date: e.target.value }))} required />
              </div>
              <div className="space-y-2">
                <Label>{saleForm.animal_ids.length > 1 ? 'Valor total (R$) *' : 'Valor (R$) *'}</Label>
                <Input type="text" inputMode="decimal" value={saleEditForm.sale_price}
                  onChange={e => setSaleEditForm(p => ({ ...p, sale_price: e.target.value }))}
                  onBlur={() => { const n = parseBRL(saleEditForm.sale_price); if (n !== null) setSaleEditForm(p => ({ ...p, sale_price: formatBRL(n) })) }}
                  placeholder="0,00" required />
              </div>
              <div className="space-y-2">
                <Label>Peso (@)</Label>
                <Input type="number" inputMode="numeric" step="1" min="0" value={saleEditForm.weight_kg} onChange={e => setSaleEditForm(p => ({ ...p, weight_kg: e.target.value }))} />
                <p className="text-xs text-muted-foreground">Da balança do comprador. Se não pesou, deixe vazio.</p>
              </div>
              <div className="space-y-2 col-span-2">
                <Label>Preço/@ (R$)</Label>
                <Input type="text" inputMode="decimal" value={saleEditForm.price_per_kg}
                  onChange={e => setSaleEditForm(p => ({ ...p, price_per_kg: e.target.value }))}
                  onBlur={() => { const n = parseBRL(saleEditForm.price_per_kg); if (n !== null) setSaleEditForm(p => ({ ...p, price_per_kg: formatBRL(n) })) }}
                  placeholder="0,00" />
              </div>
            </div>
            <BasisPicker value={saleEditForm.arroba_basis} onChange={v => setSaleEditForm(p => ({ ...p, arroba_basis: v }))} />
            <ArrobaHint a={saleArroba({
              sale_price: parseBRL(saleEditForm.sale_price) ?? 0,
              sale_date: saleEditForm.sale_date,
              weight_kg: saleEditForm.weight_kg ? Number(saleEditForm.weight_kg) : null,
              price_per_kg: parseBRL(saleEditForm.price_per_kg),
              arroba_basis: saleEditForm.arroba_basis,
            }, editingSale?.animal, ifag)} />
            <div className="space-y-2">
              <Label>Motivo da venda</Label>
              <Select value={saleEditForm.sale_reason} onValueChange={v => setSaleEditForm(p => ({ ...p, sale_reason: String(v ?? '') }))}>
                <SelectTrigger><SelectValue placeholder="Escolha o motivo" /></SelectTrigger>
                <SelectContent>
                  {Object.entries(SALE_REASONS).map(([k, label]) => <SelectItem key={k} value={k}>{label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Comprador</Label>
              <Input value={saleEditForm.buyer_name}
                onChange={e => setSaleEditForm(p => ({ ...p, buyer_name: e.target.value }))}
                onBlur={e => setSaleEditForm(p => ({ ...p, buyer_name: toTitleCase(e.target.value) }))} />
            </div>
            <FormActions
              onCancel={() => setSaleEditDialog(null)}
              isLoading={saleEditLoading}
            />
          </form>
        </DialogContent>
      </Dialog>

      {/* Expense Edit Dialog */}
      <Dialog open={expEditDialog !== null} onOpenChange={o => !o && setExpEditDialog(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Editar Despesa</DialogTitle></DialogHeader>
          <form onSubmit={updateExpense} className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Categoria</Label>
              <Select value={expEditForm.category} onValueChange={v => v && setExpEditForm(p => ({ ...p, category: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {['mao_de_obra','maquina','energia','manutencao','transporte','equipamento','veterinario','outro','fora_do_gado'].map(c => (
                    <SelectItem key={c} value={c}>{expenseCategoryLabel(c)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Data</Label>
                <Input type="date" value={expEditForm.date} onChange={e => setExpEditForm(p => ({ ...p, date: e.target.value }))} required />
              </div>
              <div className="space-y-2">
                <Label>{saleForm.animal_ids.length > 1 ? 'Valor total (R$) *' : 'Valor (R$) *'}</Label>
                <Input type="text" inputMode="decimal" value={expEditForm.amount}
                  onChange={e => setExpEditForm(p => ({ ...p, amount: e.target.value }))}
                  onBlur={() => { const n = parseBRL(expEditForm.amount); if (n !== null) setExpEditForm(p => ({ ...p, amount: formatBRL(n) })) }}
                  placeholder="0,00" required />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Descrição *</Label>
              <Input value={expEditForm.description} onChange={e => setExpEditForm(p => ({ ...p, description: e.target.value }))} required />
            </div>
            <FormActions
              onCancel={() => setExpEditDialog(null)}
              isLoading={expEditLoading}
            />
          </form>
        </DialogContent>
      </Dialog>

      {/* Purchase Dialog — edit only */}
      <Dialog open={purchaseDialog !== null} onOpenChange={o => !o && setPurchaseDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Editar Compra</DialogTitle>
          </DialogHeader>
          <form onSubmit={updatePurchase} className="space-y-4 py-2">
            <div className="space-y-1">
              <Label>Animal</Label>
              <p className="text-sm font-mono font-semibold">
                {(editingPurchase?.animal as any)?.code ?? 'sem código'}
                {(editingPurchase?.animal as any)?.name ? ` · ${(editingPurchase?.animal as any)?.name}` : ''}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Data</Label>
                <Input type="date" value={purchaseForm.purchase_date} onChange={e => setPurchaseForm(p => ({ ...p, purchase_date: e.target.value }))} required />
              </div>
              <div className="space-y-2">
                <Label>Valor (R$)</Label>
                <Input type="text" inputMode="decimal" value={purchaseForm.purchase_price}
                  onChange={e => setPurchaseForm(p => ({ ...p, purchase_price: e.target.value }))}
                  onBlur={() => { const n = parseBRL(purchaseForm.purchase_price); if (n !== null) setPurchaseForm(p => ({ ...p, purchase_price: formatBRL(n) })) }}
                  placeholder="0,00" />
              </div>
              <div className="space-y-2">
                <Label>Peso (@)</Label>
                <Input type="number" inputMode="numeric" step="1" min="0" value={purchaseForm.weight_kg} onChange={e => setPurchaseForm(p => ({ ...p, weight_kg: e.target.value }))} />
                <p className="text-xs text-muted-foreground">Da balança do vendedor. Se não pesou, deixe vazio.</p>
              </div>
              <div className="space-y-2">
                <Label>Vendedor</Label>
                <Input value={purchaseForm.seller_name}
                  onChange={e => setPurchaseForm(p => ({ ...p, seller_name: e.target.value }))}
                  onBlur={e => setPurchaseForm(p => ({ ...p, seller_name: toTitleCase(e.target.value) }))} />
              </div>
            </div>
            <FormActions
              onCancel={() => setPurchaseDialog(null)}
              isLoading={purchaseLoading}
            />
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!stopConfirm}
        onOpenChange={o => !o && setStopConfirm(null)}
        title="Parar despesa fixa"
        description={`${stopConfirm?.description ?? ''}: conta até este mês e para de contar nos próximos. Os meses que passaram continuam no custo.`}
        onConfirm={stopFixed}
        loading={stopping}
        confirmLabel="Parar"
      />
      <ConfirmDialog
        open={!!delConfirm}
        onOpenChange={o => !o && setDelConfirm(null)}
        title="Excluir Registro"
        description="Tem certeza que deseja excluir este registro?"
        onConfirm={handleDelete}
        loading={deleting}
      />
    </div>
  )
}

/** Preço por @ digitado; sem ele, valor total ÷ peso do lote (P6 item 6). */
function perArrobaOf(typed: string, total: number, weight: string) {
  const t = parseBRL(typed)
  if (t != null && t > 0) return t
  const w = Number(weight)
  return w > 0 && total > 0 ? Math.round((total / w) * 100) / 100 : null
}

const reais = (v: number) => `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`

/** "R$ 2.800/@ vivo", ou o valor por cabeça quando não há peso. */
const soldText = (a: SaleArroba) =>
  a.perArroba != null ? `${reais(a.perArroba)}/${ARROBA_BASIS[a.basis].short}${a.basisDefault ? ' (padrão do sistema)' : ''}` : `${reais(a.perHead)} por cabeça`
const refText = (r: SaleRef) => `Goiás, ${r.group}: ${reais(r.value)}${r.kind === 'arroba' ? '/@' : ' por cabeça'} (${r.label})`
const belowText = (a: SaleArroba) => `Vendeu ${a.belowPct}% abaixo da referência de Goiás`

/** Campos do cartão da venda no celular (cor neutra, Tião). */
function arrobaFields(a: SaleArroba) {
  if (a.perArroba == null && a.refs.length === 0) return []
  return [
    ...(a.perArroba != null ? [{ label: 'R$ por @', value: soldText(a) }] : []),
    ...a.refs.map(r => ({ label: 'Referência', value: refText(r) })),
    ...(a.belowPct != null ? [{ label: 'Comparação', value: belowText(a) }] : []),
  ]
}

/** Célula da tabela no computador. */
function ArrobaCell({ a, onEdit }: { a: SaleArroba; onEdit: () => void }) {
  if (a.perArroba == null && a.refs.length === 0) return null
  return (
    <div className="tabular-nums whitespace-normal min-w-56 max-w-72">
      <span className="font-medium">{soldText(a)}</span>
      {a.basisDefault && a.perArroba != null && (
        <button type="button" onClick={onEdit} className="block text-xs underline underline-offset-2 text-muted-foreground hover:text-foreground">editar carcaça ou vivo</button>
      )}
      {a.refs.map(r => <span key={r.label} className="block text-xs text-muted-foreground">{refText(r)}</span>)}
      {a.belowPct != null && <span className="block text-xs text-muted-foreground">{belowText(a)}</span>}
    </div>
  )
}

/** De que é a arroba: peso vivo (padrão) ou carcaça. */
function BasisPicker({ value, onChange }: { value: ArrobaBasis; onChange: (v: ArrobaBasis) => void }) {
  return (
    <div className="space-y-2">
      <Label>A arroba é de quê?</Label>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="A arroba é de quê?">
        {(Object.keys(ARROBA_BASIS) as ArrobaBasis[]).map(k => (
          <Button key={k} type="button" role="radio" aria-checked={value === k}
            variant={value === k ? 'default' : 'outline'} className="h-11 px-2" onClick={() => onChange(k)}>
            {ARROBA_BASIS[k].label}
          </Button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{ARROBA_BASIS[value].hint}</p>
    </div>
  )
}

/** Como a venda saiu, com a referência de Goiás, antes de salvar. Cor neutra: é pista, não acusação. */
function ArrobaHint({ a }: { a: SaleArroba }) {
  if (a.perArroba == null && a.refs.length === 0) return null
  return (
    <div className="rounded-lg border bg-muted/40 px-3 py-2 text-sm space-y-0.5">
      <p>Saiu a <span className="font-semibold tabular-nums">{soldText(a)}</span>.</p>
      {a.refs.map(r => <p key={r.label} className="tabular-nums">{refText(r)}.</p>)}
      {a.belowPct != null && <p>{belowText(a)}. Confira o motivo da venda.</p>}
      {a.refs.some(r => r.stale) && <p className="text-xs">Essa cotação tem mais de 14 dias e pode estar desatualizada.</p>}
    </div>
  )
}
