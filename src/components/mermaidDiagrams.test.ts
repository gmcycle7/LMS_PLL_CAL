import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  MERMAID_BUNDLED,
  MERMAID_BUNDLED_MODULES,
  MERMAID_DIAGRAM_TYPES,
  MERMAID_STUB_PREFIX,
  isBundledMermaidModule,
  mermaidDiagramKeyword,
  mermaidLoaderModule,
  mermaidStubSource,
  mermaidTypeOfKeyword,
  mermaidTypeOfModule,
  unbundledMermaidDiagram,
  unbundledMermaidMessage,
} from './mermaidDiagrams'
import { loadMermaidStub, mermaidDiagramWhitelist, missingBundledMermaidModules, resolveMermaidDiagramImport } from '../../plugins/mermaidWhitelist'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const MERMAID_CORE = path.join(ROOT, 'node_modules/mermaid/dist/mermaid.core.mjs')
const CORE_SRC = readFileSync(MERMAID_CORE, 'utf8')
/** mermaid.core.mjs 裡所有動態 import 的路徑（每一個都是某種圖型的 loader） */
const DYNAMIC = [...CORE_SRC.matchAll(/\bimport\("(\.\/chunks\/mermaid\.core\/[^"]+)"\)/g)].map((m) => m[1])

describe('對照表涵蓋安裝的 mermaid（升級時會在這裡失敗）', () => {
  it('mermaid.core.mjs 的每一個動態 import 都是對照表裡的圖型模組；表裡的每個模組也都還在', () => {
    expect(DYNAMIC.length).toBeGreaterThanOrEqual(20)
    const modules = new Set(DYNAMIC.map((s) => mermaidLoaderModule(s)))
    expect(modules.has(null), `無法解析的路徑：${DYNAMIC.filter((s) => mermaidLoaderModule(s) === null).join('、')}`).toBe(false)
    const unknown = [...modules].filter((m) => m !== null && !mermaidTypeOfModule(m))
    expect(unknown, '對照表 MERMAID_DIAGRAM_TYPES 沒有的新模組').toEqual([])
    const stale = MERMAID_DIAGRAM_TYPES.flatMap((t) => t.modules).filter((m) => !modules.has(m))
    expect(stale, '對照表裡、但 mermaid.core.mjs 已經不載入的模組').toEqual([])
  })

  it('每種圖型的關鍵字都對得上 mermaid.core.mjs 的某個 detector（detector 是 `/^\\s*<字首>/` 的前綴比對）', () => {
    const prefixes = [...CORE_SRC.matchAll(/\/\^\\s\*([A-Za-z0-9-]+)/g), ...CORE_SRC.matchAll(/\|(C4[A-Za-z]+)/g)].map((m) => m[1])
    expect(prefixes.length).toBeGreaterThanOrEqual(20)
    for (const t of MERMAID_DIAGRAM_TYPES) {
      const found = t.keywords.filter((k) => prefixes.some((p) => k.startsWith(p)))
      expect(found.length, `${t.id}：${t.keywords.join('、')}`).toBeGreaterThan(0)
    }
  })

  it('白名單 = flowchart、sequence、state、pie；它們的模組是 flowDiagram、sequenceDiagram、stateDiagram-v2、stateDiagram、pieDiagram', () => {
    expect([...MERMAID_BUNDLED]).toEqual(['flowchart', 'sequence', 'state', 'pie'])
    expect([...MERMAID_BUNDLED_MODULES].sort()).toEqual(['flowDiagram', 'pieDiagram', 'sequenceDiagram', 'stateDiagram', 'stateDiagram-v2'])
    for (const id of MERMAID_BUNDLED) expect(MERMAID_DIAGRAM_TYPES.some((t) => t.id === id), id).toBe(true)
  })
})

describe('build plugin（plugins/mermaidWhitelist.ts）的判定', () => {
  const importer = '/repo/node_modules/mermaid/dist/mermaid.core.mjs'

  it('mermaid.core.mjs 的動態 import：白名單的照常解析（null），其餘換成 stub；收集到的模組通過 build 結束時的檢查', () => {
    const seen = new Set<string>()
    const kept: string[] = []
    const stubbed: string[] = []
    for (const spec of DYNAMIC) {
      const r = resolveMermaidDiagramImport(spec, importer, seen)
      if (r === null) kept.push(mermaidLoaderModule(spec)!)
      else stubbed.push(r.slice(MERMAID_STUB_PREFIX.length))
    }
    expect([...new Set(kept)].sort()).toEqual([...MERMAID_BUNDLED_MODULES].sort())
    expect(stubbed).toContain('ganttDiagram')
    expect(stubbed).toContain('mindmap-definition')
    expect(stubbed).toContain('architectureDiagram')
    expect(stubbed).toContain('gitGraphDiagram')
    expect(stubbed.every((m) => !isBundledMermaidModule(m))).toBe(true)
    expect(missingBundledMermaidModules(seen)).toBeNull()
  })

  it('只動 mermaid.core.mjs 的圖型 loader：別的 importer、共用的 chunk-*.mjs、非字串的 specifier 都照常解析', () => {
    expect(resolveMermaidDiagramImport('./chunks/mermaid.core/ganttDiagram-NTVNEXSI.mjs', '/repo/src/foo.ts')).toBeNull()
    expect(resolveMermaidDiagramImport('./chunks/mermaid.core/chunk-6DBFFHIP.mjs', importer)).toBeNull()
    expect(resolveMermaidDiagramImport('./dagre-4EVJKHTY.mjs', '/repo/node_modules/mermaid/dist/chunks/mermaid.core/chunk-BO7VGL7K.mjs')).toBeNull()
    expect(resolveMermaidDiagramImport({ type: 'TemplateLiteral' }, importer)).toBeNull()
    expect(resolveMermaidDiagramImport('./chunks/mermaid.core/ganttDiagram-NTVNEXSI.mjs', 'C:\\repo\\node_modules\\mermaid\\dist\\mermaid.core.mjs')).toBe(`${MERMAID_STUB_PREFIX}ganttDiagram`)
  })

  it('build 結束時：缺了白名單的模組（mermaid 升級改名）就回報錯誤；沒看到 mermaid（seen 是空的）不報', () => {
    expect(missingBundledMermaidModules(new Set())).toBeNull()
    const msg = missingBundledMermaidModules(new Set(['flowDiagram', 'ganttDiagram']))
    expect(msg).toMatch(/sequenceDiagram/)
    expect(msg).toMatch(/MERMAID_DIAGRAM_TYPES/)
  })

  it('stub 一執行就丟出「這個圖型沒有打包進本站：<id>」；匯出 diagram（mermaid.core.mjs 解構的名字）', () => {
    const src = loadMermaidStub(`${MERMAID_STUB_PREFIX}ganttDiagram`)!
    expect(src).toBe(mermaidStubSource('ganttDiagram'))
    expect(src).toMatch(/^export const diagram = null;/)
    const run = new Function(src.replace(/^export /m, ''))
    expect(run).toThrow(unbundledMermaidMessage('gantt'))
    // 不在對照表裡的模組（升級後新增的圖型）用模組名稱
    expect(() => new Function(mermaidStubSource('newDiagram').replace(/^export /m, ''))()).toThrow('這個圖型沒有打包進本站：newDiagram')
    expect(loadMermaidStub('/repo/src/foo.ts')).toBeNull()
  })

  it('plugin 只在 build 作用、排在其他 plugin 之前', () => {
    const p = mermaidDiagramWhitelist()
    expect(p.apply).toBe('build')
    expect(p.enforce).toBe('pre')
    expect(typeof p.resolveDynamicImport).toBe('function')
    expect(typeof p.load).toBe('function')
  })
})

describe('原始碼的關鍵字（dev 與測試用它在呼叫 Mermaid 之前擋下白名單外的圖型）', () => {
  it('跳過 front matter、%%{init}%% 指令與 %% 註解', () => {
    expect(mermaidDiagramKeyword('flowchart LR\n  A --> B')).toBe('flowchart')
    expect(mermaidDiagramKeyword('  graph TD;A-->B')).toBe('graph')
    expect(mermaidDiagramKeyword('%%{init: {"flowchart": {"nodeSpacing": 26}}}%%\nflowchart TB\n  A')).toBe('flowchart')
    expect(mermaidDiagramKeyword('%% 註解\n%%{init: {}}%%\n\nstateDiagram-v2\n  [*] --> A')).toBe('stateDiagram-v2')
    expect(mermaidDiagramKeyword('---\ntitle: x\n---\nsequenceDiagram\n  A->>B: hi')).toBe('sequenceDiagram')
    expect(mermaidDiagramKeyword('xychart-beta\n  x-axis [a]')).toBe('xychart-beta')
    expect(mermaidDiagramKeyword('%%{init: {}')).toBeNull()
    expect(mermaidDiagramKeyword('')).toBeNull()
  })

  it('白名單外的 Mermaid 圖型回傳該圖型；白名單內與「不是 Mermaid 關鍵字」（語法錯誤，交給 Mermaid）回 null', () => {
    expect(unbundledMermaidDiagram('gantt\n  title x')?.id).toBe('gantt')
    expect(unbundledMermaidDiagram('%%{init: {}}%%\nmindmap\n  root')?.id).toBe('mindmap')
    expect(unbundledMermaidDiagram('C4Context\n  title x')?.id).toBe('c4')
    expect(unbundledMermaidDiagram('classDiagram-v2\n  A <|-- B')?.id).toBe('class')
    for (const ok of ['flowchart LR\n A', 'graph TD\n A', 'sequenceDiagram\n A->>B: x', 'stateDiagram-v2\n [*] --> A', 'stateDiagram\n [*] --> A', 'pie title t\n "a" : 1']) {
      expect(unbundledMermaidDiagram(ok), ok).toBeNull()
    }
    expect(unbundledMermaidDiagram('INVALID diagram')).toBeNull()
    expect(mermaidTypeOfKeyword('graph')?.id).toBe('flowchart')
  })
})

/** src 裡（不含測試）所有非測試的 .ts／.tsx */
function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name)
    if (statSync(p).isDirectory()) sourceFiles(p, out)
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$|\.testutil\.tsx?$|\.d\.ts$/.test(name)) out.push(p)
  }
  return out
}

describe('全站的圖只用白名單裡的圖型', () => {
  it('掃描 src 所有原始碼裡「字串開頭就是 Mermaid 關鍵字、而且有好幾行」的圖：圖型都在白名單裡', () => {
    const keywords = MERMAID_DIAGRAM_TYPES.flatMap((t) => t.keywords).sort((a, b) => b.length - a.length)
    const kw = keywords.map((k) => k.replace(/[-]/g, '\\-')).join('|')
    // 字串（` ' "）開頭 → 空白、`\n` 跳脫、%%{…}%% 指令 → 關鍵字 → 同一行的其餘部分 → 換行（真的換行或 `\n` 跳脫）
    const re = new RegExp(`[\`'"](?:\\s|\\\\n|%%\\{[\\s\\S]*?\\}%%)*(${kw})(?![\\w-])[^\\n\`'"]*(?:\\r?\\n|\\\\n)`, 'g')
    const count = new Map<string, number>()
    const offenders: string[] = []
    for (const file of sourceFiles(path.join(ROOT, 'src'))) {
      const text = readFileSync(file, 'utf8')
      for (const m of text.matchAll(re)) {
        const t = mermaidTypeOfKeyword(m[1])!
        count.set(t.id, (count.get(t.id) ?? 0) + 1)
        if (!MERMAID_BUNDLED.includes(t.id)) offenders.push(`${path.relative(ROOT, file)}：${m[1]}`)
      }
    }
    expect(offenders, `白名單外的圖型（要用就加進 MERMAID_BUNDLED，見 docs/dev/infra-api.md「Mermaid 圖型白名單」）`).toEqual([])
    // 掃描本身有效：站上確實有上百張 flowchart、數張 state 與 sequence
    expect(count.get('flowchart') ?? 0).toBeGreaterThan(200)
    expect(count.get('state') ?? 0).toBeGreaterThan(3)
    expect(count.get('sequence') ?? 0).toBeGreaterThan(3)
  })
})
