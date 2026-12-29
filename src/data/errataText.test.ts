/**
 * 勘誤文字（src/data/errata.json 的 location／problem／correction／evidence）的數學一律是 `$…$` LaTeX。
 *
 * 這四個欄位原本是 docs/validation.md 的原文，用 Unicode 拼公式（w*=a+c·E[x⁴]/E[x²]、σ_v、δ_{k+1}、ε^{1/B}、3.456×10⁻⁴）。
 * 使用者要求全站的數學都是 LaTeX，所以只改記號、不改數字與意思：中文與英文術語留在 `$` 外，式子在 `$` 內。
 * 數字、T-id、E-id 本身不算數學，可以留在 `$` 外（`acceptance.test.ts` 要求證據引用的數字逐字出現在這些欄位裡，所以數字的寫法不能動）。
 *
 * 這裡守住四件事：
 *   1. `$` 成對，每一段 `$…$` 都能被 KaTeX 解析（throwOnError）。
 *   2. `$…$` 之外沒有底線下標、`^` 上標、Unicode 上下標與希臘字母（以及 ≤ ≥ ≈ √ ∑ ± 這類運算符號）。例外清單 EXCEPTIONS 目前是空的。
 *   3. 全站搜尋（buildIndex.erratumEntries）用「sigma」「σ」「\sigma」都找得到同一條勘誤；截斷的第二行不會留下單獨的 `$`。
 *   4. 幾條代表性的式子還在（防止之後有人把整份檔案換成純文字版）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import katex from 'katex'
import errataFile from '@/data/errata.json'
import { accessibleText } from '@/components/speech'
import { clip, erratumEntries } from '@/components/search/buildIndex'
import { search } from '@/components/search/searchCore'
import { inlineMath, outsideMath, UNICODE_MATH } from '@/pages/dashboard/mathTextTestUtils'

type Erratum = { eid: string; location: string; problem: string; correction: string; evidence: string }
const ERRATA = (errataFile as { errata: Erratum[] }).errata
const FIELDS = ['location', 'problem', 'correction', 'evidence'] as const

/**
 * `$…$` 之外允許出現的記號：{ 'E12.correction': ['原因'] }。
 * 目前沒有：純中文敘述裡不需要 μ、σ 這類字母，單位與縮寫（fs、LSB、kHz）都是 ASCII。
 * 真的需要時（例如「μ 單位」）在這裡列出「勘誤.欄位」與理由，不要放寬下面的正規表示式。
 */
const EXCEPTIONS: Record<string, string> = {}

const SCRIPT_OR_GREEK = /[_^]/
const dollars = (s: string) => (s.match(/(?<!\\)\$/g) ?? []).length

/** TeX 指令 → validation.md 用的 Unicode 符號；沒列在這裡的指令（\sigma、\frac…）不參與比對 */
const TEX_SYMBOL: Record<string, string> = {
  le: '≤', leq: '≤', ge: '≥', geq: '≥', approx: '≈', gtrsim: '≳', lesssim: '≲', ne: '≠', neq: '≠', to: '→', rightarrow: '→',
  Rightarrow: '⇒', Longrightarrow: '⇒', implies: '⇒', Leftrightarrow: '⇔', Longleftrightarrow: '⇔', iff: '⇔', times: '×', pm: '±',
  ll: '≪', gg: '≫', propto: '∝', equiv: '≡',
}
const SUPERSCRIPTS = '⁰¹²³⁴⁵⁶⁷⁸⁹'
const SUBSCRIPTS = '₀₁₂₃₄₅₆₇₈₉'

/**
 * 把一段文字化成「數字＋關係／加減／箭號」的序列，讓 Unicode 原文與 LaTeX 版可以逐項比較：
 * 上下標數字轉成一般數字、½ 視為 1 2、1e-3 視為 10 -3、>= 視為 ≥、各種負號視為 -。
 */
function mathTokens(text: string, isTex: boolean): string[] {
  let t = text
  if (isTex) {
    t = t.replace(/\\[td]?frac\s*(\d)(\d)/g, ' $1 $2 ').replace(/\\([A-Za-z]+)/g, (_, name: string) => ` ${TEX_SYMBOL[name] ?? ''} `)
  }
  t = t.replace(/(?<=\d)e[-−](?=\d)/g, ' 10 - ').replace(/(?<=\d)e\+?(?=\d)/g, ' 10 ')
  t = t.replace(/>=/g, '≥').replace(/<=/g, '≤').replace(/½/g, ' 1 2 ').replace(/¼/g, ' 1 4 ')
  for (const digits of [SUPERSCRIPTS, SUBSCRIPTS]) {
    t = t.replace(new RegExp(`[${digits}]+`, 'g'), (run) => ` ${Array.from(run, (c) => digits.indexOf(c)).join('')} `)
  }
  t = t.replace(/[−⁻₋]/g, '-').replace(/[⁺₊]/g, '+').replace(/⟺/g, '⇔')
  return t.match(/\d+|[=<>≤≥≈≳≲≠→⇒⇔±≪≫∝≡+-]/g) ?? []
}

/** docs/validation.md「勘誤細節」裡某一條的四個欄位原文 */
function validationFields(md: string, eid: string): Record<(typeof FIELDS)[number], string> {
  const start = md.indexOf(`### ${eid}｜`)
  expect(start, `docs/validation.md 找不到 ${eid}`).toBeGreaterThanOrEqual(0)
  const rest = md.slice(start + 4)
  const end = rest.search(/^##/m)
  const section = end < 0 ? rest : rest.slice(0, end)
  const marks = ['**位置**：', '**問題**：', '**修正（網站採用）**：', '**數值證據**：']
  const at = marks.map((m) => section.indexOf(m))
  expect(at.every((i, k) => i >= 0 && (k === 0 || i > at[k - 1])), `${eid} 的欄位標題`).toBe(true)
  const [location, problem, correction, evidence] = marks.map((m, k) => section.slice(at[k] + m.length, at[k + 1] ?? section.length))
  return { location, problem, correction, evidence }
}

describe('errata.json 的文字欄位：數學是 $…$ LaTeX', () => {
  it('49 條，每條四個欄位都是非空字串', () => {
    expect(ERRATA).toHaveLength(49)
    for (const e of ERRATA) for (const f of FIELDS) expect(typeof e[f] === 'string' && e[f].length > 10, `${e.eid}.${f}`).toBe(true)
  })

  it('$ 成對；每一段 $…$ 都能被 KaTeX 解析（throwOnError）', () => {
    let spans = 0
    for (const e of ERRATA) {
      for (const f of FIELDS) {
        const text = e[f]
        expect(dollars(text) % 2, `${e.eid}.${f}：$ 不成對`).toBe(0)
        for (const tex of inlineMath(text)) {
          spans++
          expect(() => katex.renderToString(tex, { throwOnError: true, strict: 'ignore' }), `${e.eid}.${f}：${tex}`).not.toThrow()
          expect(tex.trim().length, `${e.eid}.${f}：空的 $$`).toBeGreaterThan(0)
          // JSON 裡的反斜線沒跳脫好會變成控制字元（\t → TAB、\b → BS、\f → FF、\n、\r）
          expect(Array.from(tex).some((c) => c.charCodeAt(0) < 32), `${e.eid}.${f}：TeX 內含控制字元（JSON 的 \\ 沒有跳脫？）：${tex}`).toBe(false)
        }
      }
    }
    expect(spans).toBeGreaterThan(1000)
  })

  it('$…$ 之外沒有 _ ^ 上下標、Unicode 上下標、希臘字母與數學運算符號', () => {
    const found: string[] = []
    for (const e of ERRATA) {
      for (const f of FIELDS) {
        const key = `${e.eid}.${f}`
        if (key in EXCEPTIONS) continue
        const plain = outsideMath(e[f])
        const bad = SCRIPT_OR_GREEK.exec(plain) ?? UNICODE_MATH.exec(plain) ?? /[∀-⋿]/.exec(plain)
        if (bad) found.push(`${key}：「${bad[0]}」…${plain.slice(Math.max(0, bad.index - 12), bad.index + 12)}…`)
      }
    }
    expect(found).toEqual([])
  })

  it('例外清單的每一項都真的存在、而且真的需要（不留死項目）', () => {
    for (const key of Object.keys(EXCEPTIONS)) {
      const [eid, field] = key.split('.')
      const e = ERRATA.find((x) => x.eid === eid)
      expect(e, key).toBeDefined()
      const plain = outsideMath(e![field as (typeof FIELDS)[number]])
      expect(SCRIPT_OR_GREEK.test(plain) || UNICODE_MATH.test(plain), `${key} 已經不需要例外`).toBe(true)
      expect(EXCEPTIONS[key].length).toBeGreaterThan(5)
    }
  })

  it('accessibleText 能把每個欄位念成純文字：不剩 \\ { } ^ _ $', () => {
    for (const e of ERRATA) {
      for (const f of FIELDS) {
        const spoken = accessibleText(e[f])
        expect(spoken, `${e.eid}.${f}`).not.toMatch(/[\\{}^_$]/)
      }
    }
  })

  it('只改記號：每個欄位的中文敘述、數字與關係／加減符號，和 docs/validation.md 同一條的同一欄相同', () => {
    // docs/validation.md 仍是 Unicode 原文。漢字（式子裡的 \text{目標} 這類中文也算）與 mathTokens 序列要完全相同。
    // 抓不到的：英文字母、希臘字母與括號的改動。
    const md = readFileSync(resolve(process.cwd(), 'docs/validation.md'), 'utf8')
    const han = (t: string) => (t.match(/[\u3400-\u9fff]/g) ?? []).join('')
    for (const e of ERRATA) {
      const original = validationFields(md, e.eid)
      for (const f of FIELDS) {
        expect(han(e[f]), `${e.eid}.${f}：中文敘述`).toBe(han(original[f]))
        expect(mathTokens(e[f], true), `${e.eid}.${f}：數字或運算符號`).toEqual(mathTokens(original[f], false))
      }
    }
  })

  it('代表性的式子還在（數字與寫法固定；改記號之前要先看 acceptance.test.ts 的 refText 檢查）', () => {
    const by = Object.fromEntries(ERRATA.map((e) => [e.eid, e]))
    expect(by.E01.correction).toContain(String.raw`$w^*=a+c\cdot E[x^4]/E[x^2]=67/50=1.34$`)
    expect(by.E01.correction).toContain(String.raw`3.456\times 10^{-4}/\sigma_v^2`)
    expect(by.E02.correction).toContain(String.raw`$G_N=\sum_{i=1}^N\,q_i$`)
    expect(by.E32.correction).toContain(String.raw`$\delta_{n+1}=`)
    expect(by.E16.problem).toContain(String.raw`$|E[\delta_B]| \le \varepsilon|\delta_0|$`)
    expect(by.E16.correction).toContain(String.raw`1-\varepsilon^{1/B}`)
    // 程式碼識別字用 \texttt，底線寫成 \_（不是下標）
    expect(by.E31.problem).toContain(String.raw`\texttt{gm\_code\_delay\_samples}`)
    // 證據引用的負號保持 U+2212（parseQuotedNumber 認它）
    expect(by.E14.evidence).toContain('−0.486440')
  })
})

describe('全站搜尋：勘誤的 LaTeX 文字可以用 sigma／σ／\\sigma 找到', () => {
  const entries = erratumEntries()
  const hit = (q: string) => search(entries, q, 100).flatMap((g) => g.items.map((i) => i.id))

  it('三種寫法都找得到 E01（problem 與 location 含 σ_v）', () => {
    for (const q of ['sigma', 'σ', String.raw`\sigma`, 'σ_v', String.raw`\sigma_v`, 'sigma v']) expect(hit(q), q).toContain('E01')
  })

  it('希臘字母的變體與運算符號也互通：ε／varepsilon、數字照舊', () => {
    expect(hit('ε')).toContain('E16')
    expect(hit(String.raw`\varepsilon`)).toContain('E16')
    expect(hit('1.34')).toContain('E01')
    expect(hit('E[x^4]')).toContain('E01')
  })

  it('第二行（位置）截斷時不會留下單獨的 $', () => {
    for (const e of entries) {
      expect(dollars(e.detail ?? '') % 2, `${e.id}：${e.detail}`).toBe(0)
      expect((e.detail ?? '').length).toBeLessThan(220)
    }
    // 直接測 clip：落在 $…$ 中間就退到那一段之前
    const s = String.raw`ab $x_1+x_2+x_3$ cd`
    expect(clip(s, 100)).toBe(s)
    expect(clip(s, 8)).toBe('ab…')
    expect(clip(String.raw`一二三四五六七八九十 $x$`, 12)).toBe('一二三四五六七八九十…')
  })
})
