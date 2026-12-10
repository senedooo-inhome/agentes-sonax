'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '@/lib/supabaseClient'

type Empresa = {
  id: string
  nome: string
}

type LinhaEmpresa = {
  empresa_id: string
  nome: string
  atende: boolean // true = SIM, false = NÃO
  quemAdicionou: string
  responsavelUra: string
  observacao: string
}

type Holiday = {
  nome: string
  data: Date
}

/** =========================
 *  Helpers de data / feriados
 *  ========================= */

function pad2(n: number) {
  return String(n).padStart(2, '0')
}

function toYYYYMMDD(d: Date) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

function addDays(d: Date, days: number) {
  const x = new Date(d)
  x.setDate(x.getDate() + days)
  x.setHours(0, 0, 0, 0)
  return x
}

function startOfDay(d: Date) {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}

function formatBR(d: Date) {
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`
}

function weekdayPT(d: Date) {
  const dias = [
    'Domingo',
    'Segunda-Feira',
    'Terça-Feira',
    'Quarta-Feira',
    'Quinta-Feira',
    'Sexta-Feira',
    'Sábado',
  ]
  return dias[d.getDay()]
}

/**
 * Computa Páscoa (Meeus/Jones/Butcher)
 */
function easterDate(year: number) {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return new Date(year, month - 1, day)
}

function buildHolidays(year: number): Holiday[] {
  const pascoa = easterDate(year)
  const carnaval = addDays(pascoa, -47)
  const paixao = addDays(pascoa, -2)
  const corpus = addDays(pascoa, 60)

  const fixed = (m: number, d: number) => new Date(year, m - 1, d)

  const list: Holiday[] = [
    { nome: 'Ano Novo (Confraternização Universal)', data: fixed(1, 1) },
    { nome: 'Carnaval', data: carnaval },
    { nome: 'Paixão de Cristo', data: paixao },
    { nome: 'Tiradentes', data: fixed(4, 21) },
    { nome: 'Dia do Trabalho', data: fixed(5, 1) },
    { nome: 'Corpus Christi', data: corpus },
    { nome: 'Aniversário de Caratinga', data: fixed(6, 24) },
    { nome: 'Independência do Brasil', data: fixed(9, 7) },
    { nome: 'Nossa Sra. Aparecida', data: fixed(10, 12) },
    { nome: 'Finados', data: fixed(11, 2) },
    { nome: 'Proclamação da República', data: fixed(11, 15) },
    { nome: 'Consciência Negra', data: fixed(11, 20) },
    { nome: 'Natal', data: fixed(12, 25) },
  ]

  return list
    .map((h) => ({ ...h, data: startOfDay(h.data) }))
    .sort((a, b) => a.data.getTime() - b.data.getTime())
}

/**
 * Mostra o feriado atual e só troca para o próximo 2 dias depois.
 */
function getHolidayByRule(today: Date): Holiday {
  const t = startOfDay(today)
  const y = t.getFullYear()

  const holidays = [...buildHolidays(y), ...buildHolidays(y + 1)].sort(
    (a, b) => a.data.getTime() - b.data.getTime(),
  )

  for (const h of holidays) {
    const cutoff = addDays(h.data, 2)
    if (t.getTime() <= cutoff.getTime()) return h
  }

  return holidays[0]
}

/** Lista de feriados de y-1 até y+1, ordenada */
function holidaysAround(year: number): Holiday[] {
  return [...buildHolidays(year - 1), ...buildHolidays(year), ...buildHolidays(year + 1)].sort(
    (a, b) => a.data.getTime() - b.data.getTime(),
  )
}

/** Feriado vizinho (dir = 1 → próximo, dir = -1 → anterior) */
function holidayVizinho(h: Holiday, dir: 1 | -1): Holiday {
  const lista = holidaysAround(h.data.getFullYear())
  const i = lista.findIndex((x) => toYYYYMMDD(x.data) === toYYYYMMDD(h.data))
  return lista[i + dir]
}

type RegistroSalvo = {
  empresa_id: string
  status_operacao: string | null
  quem_adicionou: string | null
  responsavel_ura: string | null
  observacao: string | null
}

function linhaDoRegistro(emp: Empresa, r?: RegistroSalvo): LinhaEmpresa {
  return {
    empresa_id: emp.id,
    nome: emp.nome,
    atende: r ? String(r.status_operacao || '').toLowerCase() === 'sim' : true,
    quemAdicionou: r?.quem_adicionou ?? '',
    responsavelUra: r?.responsavel_ura ?? '',
    observacao: r?.observacao ?? '',
  }
}

async function buscarRegistros(dataISO: string) {
  const { data, error } = await supabase
    .from('operacao_empresas')
    .select('empresa_id, status_operacao, quem_adicionou, responsavel_ura, observacao')
    .eq('data', dataISO)
  if (error) throw error
  const map = new Map<string, RegistroSalvo>()
  ;(data || []).forEach((r: RegistroSalvo) => map.set(r.empresa_id, r))
  return map
}

const CAMPOS_COMPARADOS: { campo: keyof LinhaEmpresa; label: string }[] = [
  { campo: 'atende', label: 'Call center vai atender?' },
  { campo: 'quemAdicionou', label: 'Quem adicionou' },
  { campo: 'responsavelUra', label: 'Responsável pela URA' },
  { campo: 'observacao', label: 'Observação' },
]

function valorCampo(l: LinhaEmpresa, campo: keyof LinhaEmpresa) {
  const v = l[campo]
  if (typeof v === 'boolean') return v ? 'SIM' : 'NÃO'
  return String(v ?? '').trim()
}

/** =========================
 *  Toggle SIM / NÃO
 *  ========================= */
function ToggleSimNao({
  value,
  onChange,
}: {
  value: boolean
  onChange: (v: boolean) => void
}) {
  const isSim = value

  return (
    <button
      type="button"
      onClick={() => onChange(!value)}
      className={[
        'relative inline-flex h-8 w-[104px] items-center rounded-full border transition',
        isSim ? 'border-green-300 bg-green-50' : 'border-red-300 bg-red-50',
      ].join(' ')}
      aria-label="Alternar SIM/NÃO"
      title={isSim ? 'SIM' : 'NÃO'}
    >
      <span
        className={[
          'absolute left-3 text-[12px] font-extrabold tracking-wide',
          isSim ? 'text-green-700' : 'text-red-700 opacity-0',
        ].join(' ')}
      >
        SIM
      </span>
      <span
        className={[
          'absolute right-3 text-[12px] font-extrabold tracking-wide',
          !isSim ? 'text-red-700' : 'text-green-700 opacity-0',
        ].join(' ')}
      >
        NÃO
      </span>

      <span
        className={[
          'inline-block h-6 w-6 transform rounded-full bg-white shadow transition',
          isSim ? 'translate-x-[72px]' : 'translate-x-[8px]',
          isSim ? 'ring-2 ring-green-400' : 'ring-2 ring-red-400',
        ].join(' ')}
      />
    </button>
  )
}

/** =========================
 *  Página
 *  ========================= */
export default function OperacaoEmpresaPage() {
  const [holidayPadrao, setHolidayPadrao] = useState<Holiday>(() => getHolidayByRule(new Date()))
  const [holiday, setHoliday] = useState<Holiday>(holidayPadrao)
  const selecaoManual = useRef(false)
  const [recarregar, setRecarregar] = useState(0)

  const [linhas, setLinhas] = useState<LinhaEmpresa[]>([])
  const [empresas, setEmpresas] = useState<Empresa[]>([])
  const [regsAnterior, setRegsAnterior] = useState<Map<string, RegistroSalvo>>(new Map())
  const [carregando, setCarregando] = useState(true)
  const [salvando, setSalvando] = useState(false)
  const [aplicando, setAplicando] = useState(false)
  const [mostrarDiferencas, setMostrarDiferencas] = useState(false)

  const totalEmpresas = useMemo(() => linhas.length, [linhas])
  const holidayKey = toYYYYMMDD(holiday.data)
  const proximoFeriado = useMemo(() => holidayVizinho(holiday, 1), [holidayKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const feriadoAnterior = useMemo(() => holidayVizinho(holiday, -1), [holidayKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const vendoOutroFeriado = holidayKey !== toYYYYMMDD(holidayPadrao.data)

  // Opções do filtro: 3 feriados antes do atual até 10 depois
  const opcoesFeriado = useMemo(() => {
    const lista = holidaysAround(holidayPadrao.data.getFullYear())
    const i = lista.findIndex((h) => toYYYYMMDD(h.data) === toYYYYMMDD(holidayPadrao.data))
    const opcoes = lista.slice(Math.max(0, i - 3), i + 11)
    if (!opcoes.some((h) => toYYYYMMDD(h.data) === holidayKey)) opcoes.push(holiday)
    return opcoes.sort((a, b) => a.data.getTime() - b.data.getTime())
  }, [holidayPadrao, holidayKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // Atualiza feriado padrão automaticamente (sem sobrescrever um filtro escolhido pelo usuário)
  useEffect(() => {
    const tick = () => {
      const h = getHolidayByRule(new Date())
      const mesmo = (prev: Holiday) => toYYYYMMDD(prev.data) === toYYYYMMDD(h.data)
      setHolidayPadrao((prev) => (mesmo(prev) ? prev : h))
      if (!selecaoManual.current) setHoliday((prev) => (mesmo(prev) ? prev : h))
    }
    tick()
    const id = setInterval(tick, 30 * 60 * 1000)
    return () => clearInterval(id)
  }, [])

  function updateLinha(empresa_id: string, patch: Partial<LinhaEmpresa>) {
    setLinhas((prev) => prev.map((l) => (l.empresa_id === empresa_id ? { ...l, ...patch } : l)))
  }

  function selecionarFeriado(dataISO: string) {
    const h = opcoesFeriado.find((x) => toYYYYMMDD(x.data) === dataISO)
    if (!h) return
    selecaoManual.current = dataISO !== toYYYYMMDD(holidayPadrao.data)
    setHoliday(h)
  }

  // 1) Carrega lista de empresas
  useEffect(() => {
    async function carregarEmpresas() {
      try {
        setCarregando(true)

        const { data: empData, error: empErr } = await supabase
          .from('empresas')
          .select('id, nome')
          .order('nome', { ascending: true })

        if (empErr) throw empErr

        const emps: Empresa[] = (empData || []).map((e: any) => ({
          id: e.id,
          nome: e.nome,
        }))

        setEmpresas(emps)
        setLinhas(emps.map((emp) => linhaDoRegistro(emp)))
      } catch (err) {
        console.error('Erro ao carregar empresas', err)
        alert('Não foi possível carregar empresas.')
      } finally {
        setCarregando(false)
      }
    }

    carregarEmpresas()
  }, [])

  // 2) Sempre que mudar o feriado selecionado, busca os registros dele
  //    e os do feriado anterior (para mostrar as diferenças)
  useEffect(() => {
    if (!empresas.length) return
    let cancelado = false

    async function carregarRegistrosSalvos() {
      try {
        setCarregando(true)
        const [atual, anterior] = await Promise.all([
          buscarRegistros(holidayKey),
          buscarRegistros(toYYYYMMDD(feriadoAnterior.data)),
        ])
        if (cancelado) return
        setLinhas(empresas.map((emp) => linhaDoRegistro(emp, atual.get(emp.id))))
        setRegsAnterior(anterior)
      } catch (err) {
        console.error('Erro ao carregar registros salvos', err)
      } finally {
        if (!cancelado) setCarregando(false)
      }
    }

    carregarRegistrosSalvos()
    return () => {
      cancelado = true
    }
  }, [holidayKey, empresas, recarregar]) // eslint-disable-line react-hooks/exhaustive-deps

  // Diferenças entre o que está na tela e o feriado anterior salvo
  const diferencas = useMemo(() => {
    if (!regsAnterior.size) return []
    const lista: { empresa_id: string; empresa: string; campo: string; antes: string; agora: string }[] = []
    for (const l of linhas) {
      const anterior = linhaDoRegistro({ id: l.empresa_id, nome: l.nome }, regsAnterior.get(l.empresa_id))
      for (const { campo, label } of CAMPOS_COMPARADOS) {
        const antes = valorCampo(anterior, campo)
        const agora = valorCampo(l, campo)
        if (antes !== agora) {
          lista.push({ empresa_id: l.empresa_id, empresa: l.nome, campo: label, antes, agora })
        }
      }
    }
    return lista
  }, [linhas, regsAnterior])

  const empresasAlteradas = useMemo(() => new Set(diferencas.map((d) => d.empresa_id)), [diferencas])

  function montarPayload(h: Holiday) {
    return linhas.map((l) => ({
      data: toYYYYMMDD(h.data),
      feriado: h.nome,
      empresa_id: l.empresa_id,
      status_operacao: l.atende ? 'Sim' : 'Não',
      quem_adicionou: l.quemAdicionou?.trim() || null,
      responsavel_ura: l.responsavelUra?.trim() || null,
      observacao: l.observacao?.trim() || null,
    }))
  }

  async function salvarTudo(e: React.FormEvent) {
    e.preventDefault()

    if (!linhas.length) {
      alert('Nenhuma empresa carregada.')
      return
    }

    try {
      setSalvando(true)

      // ✅ UPSERT para atualizar se já existir (precisa UNIQUE em data+empresa_id)
      const { error } = await supabase
        .from('operacao_empresas')
        .upsert(montarPayload(holiday), { onConflict: 'data,empresa_id' })

      if (error) throw error

      alert('Registros salvos! ✅')
    } catch (err: any) {
      console.error(err)
      alert('Erro ao salvar: ' + (err?.message || 'Erro desconhecido'))
    } finally {
      setSalvando(false)
    }
  }

  async function aplicarNoProximoFeriado() {
    if (!linhas.length) {
      alert('Nenhuma empresa carregada.')
      return
    }

    const prox = proximoFeriado
    const proxISO = toYYYYMMDD(prox.data)

    try {
      setAplicando(true)

      const { count, error: errCount } = await supabase
        .from('operacao_empresas')
        .select('empresa_id', { count: 'exact', head: true })
        .eq('data', proxISO)
      if (errCount) throw errCount

      let msg =
        `Aplicar as regras de "${holiday.nome}" (${formatBR(holiday.data)}) para o próximo feriado ` +
        `"${prox.nome}" (${formatBR(prox.data)})?\n\n` +
        'Serão copiados os dados exibidos na tela (atende, quem adicionou, responsável pela URA e observação) de todas as empresas.'
      if (count && count > 0) {
        msg += `\n\n⚠ O feriado "${prox.nome}" já possui ${count} registro(s), que serão SUBSTITUÍDOS.`
      }
      if (!confirm(msg)) return

      const { error } = await supabase
        .from('operacao_empresas')
        .upsert(montarPayload(prox), { onConflict: 'data,empresa_id' })
      if (error) throw error

      selecaoManual.current = proxISO !== toYYYYMMDD(holidayPadrao.data)
      setHoliday(prox)
      setMostrarDiferencas(true)
      alert(`Regras aplicadas para ${prox.nome} (${formatBR(prox.data)})! ✅\nAgora você está visualizando esse feriado.`)
    } catch (err: any) {
      console.error(err)
      alert('Erro ao aplicar no próximo feriado: ' + (err?.message || 'Erro desconhecido'))
    } finally {
      setAplicando(false)
    }
  }

  async function resetTela() {
    // “Cancelar” = voltar o feriado padrão atual e recarregar do banco
    selecaoManual.current = false
    setHoliday(holidayPadrao)
    setRecarregar((n) => n + 1)
  }

  const tableMaxH = 'max-h-[calc(100vh-260px)]'

  return (
    <main className="min-h-screen w-full bg-[#f3f6f9]">
      <div className="w-full px-4 py-4 md:px-6 md:py-6">
        <div className="w-full rounded-2xl bg-white shadow-[0_20px_60px_rgba(0,0,0,0.10)] ring-1 ring-black/5">
          {/* header topo */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b bg-[#f7fafc] px-6 py-5">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#7fb9d7] text-white shadow">
                🗓️
              </div>
              <div>
                <h1 className="text-lg font-extrabold tracking-tight text-[#1f2a37]">
                  Cadastro de Novo Feriado
                </h1>
                <p className="mt-1 text-[12px] text-gray-600">
                  Preencha por empresa. O sistema troca automaticamente para o próximo feriado{' '}
                  <b>(2 dias após o atual)</b>.
                </p>
              </div>
            </div>

            {/* DATA + dia da semana */}
            <div className="min-w-[260px]">
              <div className="flex items-center justify-between">
                <label className="text-[12px] font-extrabold text-[#1f2a37]">DATA DO FERIADO</label>
                <span className="text-[12px] font-semibold text-gray-700">{weekdayPT(holiday.data)}</span>
              </div>
              <div className="mt-1 flex items-center gap-2 rounded-xl border bg-white px-3 py-2 shadow-sm">
                <div className="text-sm font-extrabold text-[#1f2a37]">{formatBR(holiday.data)}</div>
                <div className="ml-auto text-[12px] text-gray-500">{toYYYYMMDD(holiday.data)}</div>
              </div>
            </div>
          </div>

          {/* faixa: feriado */}
          <div className="px-6 py-4">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <label className="text-[12px] font-extrabold text-[#1f2a37]">FERIADO</label>
              <div className="flex items-center gap-2">
                <label htmlFor="filtro-feriado" className="text-[12px] font-extrabold text-[#1f2a37]">
                  FILTRAR FERIADO
                </label>
                <select
                  id="filtro-feriado"
                  value={holidayKey}
                  onChange={(e) => selecionarFeriado(e.target.value)}
                  className="rounded-lg border bg-white px-3 py-2 text-[12px] font-semibold text-[#1f2a37] outline-none focus:ring-2 focus:ring-[#7fb9d7]"
                >
                  {opcoesFeriado.map((h) => {
                    const k = toYYYYMMDD(h.data)
                    return (
                      <option key={k} value={k}>
                        {formatBR(h.data)} — {h.nome}
                        {k === toYYYYMMDD(holidayPadrao.data) ? ' (atual)' : ''}
                      </option>
                    )
                  })}
                </select>
              </div>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-3 rounded-xl border bg-white px-3 py-3 shadow-sm">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#183a63] text-white">
                🎯
              </div>
              <div className="text-sm font-extrabold tracking-wide text-[#183a63]">{holiday.nome}</div>
              {vendoOutroFeriado && (
                <span className="rounded-full bg-amber-50 px-3 py-1 text-[11px] font-bold text-amber-700 ring-1 ring-amber-200">
                  Visualizando outro feriado — atual: {holidayPadrao.nome}
                </span>
              )}

              <button
                type="button"
                onClick={aplicarNoProximoFeriado}
                disabled={aplicando || carregando || linhas.length === 0}
                className="ml-auto rounded-xl border border-[#5ea7cf] bg-white px-4 py-2 text-[12px] font-extrabold text-[#2b7fae] shadow-sm hover:bg-[#eef6fb] disabled:opacity-50"
                title="Copia as informações desta tela para o próximo feriado"
              >
                {aplicando
                  ? 'APLICANDO…'
                  : `APLICAR REGRAS PARA O PRÓXIMO FERIADO (${proximoFeriado.nome} – ${formatBR(proximoFeriado.data)})`}
              </button>
            </div>

            {/* diferenças em relação ao feriado anterior */}
            <div className="mt-3 rounded-xl border bg-[#f8fafc] px-3 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[12px] text-[#1f2a37]">
                  <b>Diferenças em relação ao feriado anterior:</b> {feriadoAnterior.nome} ({formatBR(feriadoAnterior.data)})
                  {' — '}
                  {carregando ? (
                    'carregando…'
                  ) : !regsAnterior.size ? (
                    <span className="text-gray-500">feriado anterior sem registros salvos para comparar.</span>
                  ) : diferencas.length === 0 ? (
                    <span className="font-semibold text-green-700">nenhuma diferença.</span>
                  ) : (
                    <span className="font-semibold text-[#c2410c]">
                      {diferencas.length} diferença(s) em {empresasAlteradas.size} empresa(s).
                    </span>
                  )}
                </div>
                {diferencas.length > 0 && !carregando && (
                  <button
                    type="button"
                    onClick={() => setMostrarDiferencas((v) => !v)}
                    className="rounded-lg border bg-white px-3 py-1.5 text-[12px] font-bold text-[#1f2a37] shadow-sm hover:bg-gray-50"
                  >
                    {mostrarDiferencas ? 'OCULTAR DIFERENÇAS' : 'VER DIFERENÇAS'}
                  </button>
                )}
              </div>

              {mostrarDiferencas && diferencas.length > 0 && !carregando && (
                <div className="mt-3 max-h-64 overflow-auto rounded-lg border bg-white">
                  <table className="w-full text-left text-[12px]">
                    <thead className="sticky top-0 bg-[#f3f4f6] text-[#1f2a37]">
                      <tr>
                        <th className="px-3 py-2 font-extrabold">EMPRESA</th>
                        <th className="px-3 py-2 font-extrabold">CAMPO</th>
                        <th className="px-3 py-2 font-extrabold">{feriadoAnterior.nome.toUpperCase()}</th>
                        <th className="px-3 py-2 font-extrabold">{holiday.nome.toUpperCase()}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {diferencas.map((d, i) => (
                        <tr key={`${d.empresa_id}-${d.campo}`} className={i % 2 === 0 ? 'bg-white' : 'bg-[#f8fafc]'}>
                          <td className="border-t px-3 py-2 font-bold text-[#1f2a37]">{d.empresa}</td>
                          <td className="border-t px-3 py-2 text-gray-700">{d.campo}</td>
                          <td className="border-t px-3 py-2 text-red-700 line-through decoration-red-300">{d.antes || '—'}</td>
                          <td className="border-t px-3 py-2 font-semibold text-green-700">{d.agora || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="border-t px-3 py-2 text-[11px] text-gray-500">
                    * Compara o que está na tela (inclusive alterações ainda não salvas) com o que foi salvo no feriado anterior.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* tabela */}
          <form onSubmit={salvarTudo} className="px-6 pb-6">
            <div className="overflow-hidden rounded-xl border bg-white shadow-sm">
              <div className="grid grid-cols-[2.1fr_1.1fr_1.1fr_1.1fr_1.6fr] gap-0 bg-[#f3f4f6]">
                <div className="px-4 py-3 text-[12px] font-extrabold text-[#1f2a37]">
                  NOME DA EMPRESA
                </div>
                <div className="px-4 py-3 text-[12px] font-extrabold text-[#1f2a37]">
                  CALL CENTER VAI ATENDER?
                </div>
                <div className="px-4 py-3 text-[12px] font-extrabold text-[#1f2a37]">
                  QUEM ADICIONOU
                </div>
                <div className="px-4 py-3 text-[12px] font-extrabold text-[#1f2a37]">
                  RESPONSÁVEL PELA URA
                </div>
                <div className="px-4 py-3 text-[12px] font-extrabold text-[#1f2a37]">
                  OBSERVAÇÃO
                </div>
              </div>

              <div className={[tableMaxH, 'overflow-auto'].join(' ')}>
                {carregando ? (
                  <div className="p-6 text-[12px] text-gray-600">Carregando…</div>
                ) : (
                  linhas.map((l, idx) => (
                    <div
                      key={l.empresa_id}
                      className={[
                        'grid grid-cols-[2.1fr_1.1fr_1.1fr_1.1fr_1.6fr] items-center',
                        idx % 2 === 0 ? 'bg-white' : 'bg-[#f8fafc]',
                        'border-t',
                      ].join(' ')}
                    >
                      <div className="px-4 py-3 text-[12px] font-bold text-[#1f2a37]">
                        {l.nome}
                        {empresasAlteradas.has(l.empresa_id) && (
                          <span
                            className="ml-2 inline-block rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-bold text-[#c2410c] ring-1 ring-orange-200"
                            title={`Diferente de ${feriadoAnterior.nome}`}
                          >
                            alterado
                          </span>
                        )}
                      </div>

                      <div className="px-4 py-3">
                        <ToggleSimNao
                          value={l.atende}
                          onChange={(v) => updateLinha(l.empresa_id, { atende: v })}
                        />
                      </div>

                      <div className="px-4 py-3">
                        <input
                          className="w-full rounded-lg border bg-white px-3 py-2 text-[12px] text-[#1f2a37] outline-none focus:ring-2 focus:ring-[#7fb9d7]"
                          value={l.quemAdicionou}
                          onChange={(e) => updateLinha(l.empresa_id, { quemAdicionou: e.target.value })}
                          placeholder="Digite quem adicionou"
                        />
                      </div>

                      <div className="px-4 py-3">
                        <input
                          className="w-full rounded-lg border bg-white px-3 py-2 text-[12px] text-[#1f2a37] outline-none focus:ring-2 focus:ring-[#7fb9d7]"
                          value={l.responsavelUra}
                          onChange={(e) => updateLinha(l.empresa_id, { responsavelUra: e.target.value })}
                          placeholder="Digite o responsável"
                        />
                      </div>

                      <div className="px-4 py-3">
                        <textarea
                          rows={2}
                          className="w-full resize-none rounded-lg border bg-white px-3 py-2 text-[12px] text-[#1f2a37] outline-none focus:ring-2 focus:ring-[#7fb9d7]"
                          value={l.observacao}
                          onChange={(e) => updateLinha(l.empresa_id, { observacao: e.target.value })}
                          placeholder='Ex.: "Atendimento reduzido / URA ajustada..."'
                        />
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* rodapé */}
            <div className="mt-4 flex items-center justify-between">
              <div className="text-[12px] text-gray-600">
                {totalEmpresas > 0 ? `${totalEmpresas} empresa(s)` : ''}
              </div>

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={resetTela}
                  className="rounded-xl border bg-white px-6 py-3 text-[12px] font-extrabold text-[#1f2a37] shadow-sm hover:bg-gray-50"
                >
                  CANCELAR
                </button>

                <button
                  type="submit"
                  disabled={salvando || carregando || linhas.length === 0}
                  className="rounded-xl bg-[#5ea7cf] px-8 py-3 text-[12px] font-extrabold text-white shadow-sm hover:bg-[#4f9ac4] disabled:opacity-50"
                >
                  {salvando ? 'SALVANDO…' : 'SALVAR'}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </main>
  )
}
