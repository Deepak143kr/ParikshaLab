import * as pdfjsLib from 'pdfjs-dist'
// Vite bundles worker cleanly via ?url
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { ExamId, OptionKey, ParsedPaperShift, Question, QuestionOption } from '../types'
import { classifyQuestionSection, detectExamFromText } from '../data/exams'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

export interface PdfShiftRange {
  id: string
  title: string
  startPage: number // 1-based inclusive
  endPage: number // 1-based inclusive
  examDate?: string
  examTime?: string
  subjectGroup?: string
  questionCountHint?: number
  qStart?: number
  qEnd?: number
  isSubChapter?: boolean
}

export type PdfBookKind = 'shifts' | 'chapterwise-book' | 'single'

export interface LoadedPdfHandle {
  fileName: string
  numPages: number
  detectedExam: ExamId | null
  pdfKind: PdfBookKind
  shifts: PdfShiftRange[]
  subChapters?: PdfShiftRange[]
  rawBuffer: ArrayBuffer
  doc: pdfjsLib.PDFDocumentProxy
}

interface TextChunk {
  str: string
  x: number
  y: number
  w: number
  h: number
}

interface Rect {
  x1: number
  y1: number
  x2: number
  y2: number
}

const OPTION_KEYS: OptionKey[] = ['A', 'B', 'C', 'D']

/**
 * Normalize common PDF split ligatures like "pro fi t" -> "profit", "fi rst" -> "first"
 */
export function normalizePdfText(raw: string): string {
  return raw
    .replace(/\u00a0/g, ' ')
    .replace(/ﬁ/g, 'fi')
    .replace(/ﬂ/g, 'fl')
    .replace(/ﬀ/g, 'ff')
    .replace(/ﬃ/g, 'ffi')
    .replace(/ﬄ/g, 'ffl')
    // Repair spaced-out ligature runs produced by Chrome/Skia/Playwright PDF exports (e.g., "o ff ers", "fi rst", "Simpli fi cation", "Di ff erences")
    .replace(/(\w)\s+ffi\s+(\w)/g, '$1ffi$2')
    .replace(/(\w)\s+ffl\s+(\w)/g, '$1ffl$2')
    .replace(/(\w)\s+fi\s+(\w)/g, '$1fi$2')
    .replace(/(\w)\s+fl\s+(\w)/g, '$1fl$2')
    .replace(/(\w)\s+ff\s+(\w)/g, '$1ff$2')
    .replace(/\b(fi|fl|ff|ffi|ffl)\s+([a-z]{2,})/g, '$1$2')
    .replace(/([a-z]{2,})\s+(fi|fl|ff|ffi|ffl)\b/g, '$1$2')
    .replace(/([A-Za-z])\s+(ff|fi|fl)\s*([a-z]+)/g, '$1$2$3')
    .replace(/\s+/g, ' ')
    .trim()
}

function isGreenColor(colorStr: string): boolean {
  const s = String(colorStr || '').trim().toLowerCase()
  if (!s.startsWith('#') || (s.length !== 7 && s.length !== 4)) return false
  let r = 0, g = 0, b = 0
  if (s.length === 7) {
    r = parseInt(s.slice(1, 3), 16)
    g = parseInt(s.slice(3, 5), 16)
    b = parseInt(s.slice(5, 7), 16)
  } else {
    r = parseInt(s[1] + s[1], 16)
    g = parseInt(s[2] + s[2], 16)
    b = parseInt(s[3] + s[3], 16)
  }
  // Matches soft emerald (#ecfdf5, #dcfce7, #d1fae5, #e8f5e9, #c8e6c9) AND strong green (#16a34a, #22c55e, #008000, #10b981, #2e7d32)
  const isSoftGreenBg = g >= 210 && g > r + 6 && g > b + 2 && r <= 245 && b <= 248 && r < g
  const isStrongGreen = g >= 110 && g > r + 25 && g > b + 15
  // Exclude near-white and gray (#ffffff, #e2e8f0, #e5e7eb)
  if (Math.abs(r - g) < 5 && Math.abs(g - b) < 5) return false
  return isSoftGreenBg || isStrongGreen
}

function multMatrix(m1: number[], m2: number[]): number[] {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ]
}

function applyPoint(m: number[], x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}

function mapPdfSectionToExamSection(rawSec: string, examId: ExamId): string {
  const s = rawSec.toLowerCase().trim()
  if (!s) return ''
  if (examId === 'rrb-ntpc-cbt1' || examId === 'rrb-ntpc-cbt2') {
    if (/quant|math|arith|numer/.test(s)) return 'Mathematics'
    if (/reason|intel|gi\b/.test(s)) return 'General Intelligence & Reasoning'
    if (/ga\b|general awareness|gk\b|science|current/.test(s)) return 'General Awareness'
  }
  if (examId === 'rrb-group-d') {
    if (/science|phy|chem|bio/.test(s)) return 'General Science'
    if (/quant|math/.test(s)) return 'Mathematics'
    if (/reason|intel/.test(s)) return 'General Intelligence & Reasoning'
    if (/ga\b|awareness|current|gk\b/.test(s)) return 'General Awareness & Current Affairs'
  }
  if (examId === 'ssc-cgl-t1' || examId === 'ssc-chsl-t1') {
    if (/english|comprehension|verbal/.test(s)) {
      return examId === 'ssc-chsl-t1' ? 'English Language' : 'English Comprehension'
    }
    if (/reason|intel/.test(s)) {
      return examId === 'ssc-chsl-t1' ? 'General Intelligence' : 'General Intelligence & Reasoning'
    }
    if (/quant|math/.test(s)) return 'Quantitative Aptitude'
    if (/ga\b|awareness|gk\b|general studies/.test(s)) return 'General Awareness'
  }
  return rawSec
}

/**
 * Extract structured sub-chapters from Inspector Baba-style "Chapter-wise Index" pages (§IDX2§)
 * Columns: S. No. | Chapter Name | Page no. | Question no. | No. of questions
 */
async function extractSubChaptersFromIndex(
  doc: pdfjsLib.PDFDocumentProxy,
  pageOffset: number,
  maxScanPages = 10
): Promise<PdfShiftRange[]> {
  const subs: PdfShiftRange[] = []
  let inIdx2 = false
  let currentSubject = ''
  let currentSubGroup = ''
  let idxCounter = 0

  for (let p = 1; p <= Math.min(maxScanPages, doc.numPages); p++) {
    const page = await doc.getPage(p)
    const tc = await page.getTextContent()
    const rawItems: TextChunk[] = []
    for (const it of tc.items) {
      if ('str' in it && typeof it.str === 'string' && it.str.trim().length > 0) {
        rawItems.push({
          str: it.str,
          x: it.transform[4],
          y: it.transform[5],
          w: it.width || 0,
          h: it.height || 8,
        })
      }
    }
    const joined = rawItems.map((i) => i.str).join(' ')
    if (/§IDX2§|chapter-wise index/i.test(joined)) {
      inIdx2 = true
    } else if (inIdx2 && /§CH\d+§|\[CBT-[12]/i.test(joined)) {
      break
    }
    if (!inIdx2) continue

    const lines = groupIntoVisualLines(rawItems)
    for (const l of lines) {
      const t = l.text
      if (!t || /^§IDX2§|^chapter-wise index|^s\.\s*no\.|^go\s+to\s+index|^for more such/i.test(t)) continue
      // Subject heading like "01 · Static GK"
      const subMatch = t.match(/^\d{1,2}\s*[·•\-]\s*(.+)$/)
      if (subMatch && l.items.length <= 6 && !/\d+\s*-\s*\d+\s+\d+$/.test(t)) {
        currentSubject = normalizePdfText(subMatch[1])
        currentSubGroup = ''
        continue
      }
      // Sub-heading like "Ancient History" / "Modern History" / "Medieval History"
      if (
        /^(ancient|medieval|modern)\s+history$/i.test(t) ||
        (/^[A-Z][A-Za-z &/()-]{3,35}$/.test(t) && !/\d/.test(t))
      ) {
        currentSubGroup = t
        continue
      }
      // Table row: "1. Dance 7 - 10 01 - 33 33" OR "3. Festivals & Fairs 14 66 - 68 03" OR "1. Agreements 241 01 01"
      const rowMatch = t.match(
        /^(\d{1,2})\.\s+(.+?)\s+(\d{1,3})(?:\s*-\s*(\d{1,3}))?\s+(\d{1,4})(?:\s*-\s*(\d{1,4}))?\s+(\d{1,4})$/
      )
      if (rowMatch) {
        const chName = normalizePdfText(rowMatch[2])
        const printedStart = parseInt(rowMatch[3], 10)
        const printedEnd = rowMatch[4] ? parseInt(rowMatch[4], 10) : printedStart
        const qStart = parseInt(rowMatch[5], 10)
        const qEnd = rowMatch[6] ? parseInt(rowMatch[6], 10) : qStart
        const count = parseInt(rowMatch[7], 10)
        const startPage = Math.max(1, printedStart + pageOffset)
        const endPage = Math.min(doc.numPages, Math.max(startPage, printedEnd + pageOffset))
        idxCounter++
        const label = currentSubGroup ? `${currentSubject} › ${currentSubGroup}` : currentSubject
        subs.push({
          id: `sub-${idxCounter}`,
          title: chName,
          subjectGroup: label || 'General',
          startPage,
          endPage,
          qStart,
          qEnd,
          questionCountHint: count,
          isSubChapter: true,
        })
      }
    }
  }
  return subs
}

/**
 * Step 1: Open PDF, read metadata, bookmarks/outline, and detect shifts OR chapterwise PYQ books!
 */
export async function inspectPdfFile(file: File): Promise<LoadedPdfHandle> {
  const rawBuffer = await file.arrayBuffer()
  const doc = await pdfjsLib.getDocument({ data: rawBuffer.slice(0) }).promise
  const numPages = doc.numPages

  // Gather sample text from first 8 pages to detect exam type & format
  let sampleText = file.name + ' '
  for (let p = 1; p <= Math.min(8, numPages); p++) {
    const page = await doc.getPage(p)
    const tc = await page.getTextContent()
    sampleText += tc.items.map((it) => ('str' in it ? it.str : '')).join(' ') + '\n'
  }
  const detectedExam = detectExamFromText(sampleText)

  const looksChapterwiseBook =
    /chapter[\s-]*wise\s*(solved|index|pyq|questions?)|subject\s*&\s*chapter[\s-]*wise|§CH\d+§|§IDX\d?§|smart approach|ans\.\([a-d]\)|answer\s*\([a-d]\)|inspector baba/i.test(
      sampleText
    )

  // Try extracting PDF Outline (bookmarks) for multi-paper compilations OR chapterwise PYQ books!
  const shifts: PdfShiftRange[] = []
  try {
    const outline = await doc.getOutline()
    if (outline && outline.length >= 2) {
      const resolved: { title: string; page: number }[] = []
      for (const item of outline) {
        if (!item.dest) continue
        let dest: unknown = item.dest
        if (typeof dest === 'string') {
          dest = await doc.getDestination(dest)
        }
        if (Array.isArray(dest) && dest[0]) {
          try {
            const idx = await doc.getPageIndex(dest[0] as Parameters<typeof doc.getPageIndex>[0])
            resolved.push({ title: normalizePdfText(item.title), page: idx + 1 })
          } catch {
            // skip invalid dest
          }
        }
      }
      // Filter out non-content front matter entries like "Front & About", "Cover", "Index"
      const contentEntries = resolved.filter(
        (r) =>
          !/^(front|about|index|chapter-wise index|table of contents|cover|contents|disclaimer|note)\b/i.test(
            r.title
          )
      )
      if (contentEntries.length >= 2) {
        for (let i = 0; i < contentEntries.length; i++) {
          const cur = contentEntries[i]
          const next = contentEntries[i + 1]
          const endPage = next ? Math.max(cur.page, next.page - 1) : numPages
          const dateMatch = cur.title.match(/(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}|\d{2}[/-]\d{2}[/-]\d{4})/)
          const timeMatch = cur.title.match(/(\d{1,2}:\d{2}\s*[APap][Mm]\s*[-–]\s*\d{1,2}:\d{2}\s*[APap][Mm])/)
          shifts.push({
            id: `shift-${i + 1}`,
            title: cur.title,
            startPage: cur.page,
            endPage,
            examDate: dateMatch?.[1],
            examTime: timeMatch?.[1],
          })
        }
      }
    }
  } catch {
    // outline unavailable
  }

  // Decide PDF kind: 'chapterwise-book' | 'shifts' | 'single'
  let pdfKind: PdfBookKind = 'single'
  const entriesLookLikeShifts = shifts.some((s) => /\b(set\s*\d+|shift\s*[-–\d]|morning|afternoon|evening|\d{1,2}:\d{2}\s*[ap]m)\b/i.test(s.title))
  if (looksChapterwiseBook || (shifts.length >= 4 && !entriesLookLikeShifts)) {
    pdfKind = 'chapterwise-book'
  } else if (shifts.length >= 2) {
    pdfKind = 'shifts'
  }

  // If chapterwise book has a printed Index with question counts, enrich chapter entries + extract sub-chapters!
  let subChapters: PdfShiftRange[] | undefined
  if (pdfKind === 'chapterwise-book') {
    // Find page offset between printed Index page numbers and actual PDF page numbers
    let pageOffset = 0
    if (shifts.length > 0) {
      for (let p = 1; p <= Math.min(4, numPages); p++) {
        const page = await doc.getPage(p)
        const tc = await page.getTextContent()
        const raw: TextChunk[] = []
        for (const it of tc.items) {
          if ('str' in it && typeof it.str === 'string' && it.str.trim()) {
            raw.push({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width || 0, h: it.height || 8 })
          }
        }
        const lines = groupIntoVisualLines(raw)
        for (const l of lines) {
          // Match "01 Simplification 65 3" or "01 Static GK 10 183 7"
          const m = l.text.match(/^0?1\s+([A-Za-z &/()-]+?)\s+(?:\d{1,3}\s+)?(\d{1,4})\s+(\d{1,3})$/)
          if (m && shifts[0].title.toLowerCase().includes(m[1].trim().toLowerCase().slice(0, 6))) {
            const printedFirst = parseInt(m[3], 10)
            pageOffset = shifts[0].startPage - printedFirst
            break
          }
        }
        if (pageOffset !== 0) break
      }
      // Enrich chapter question counts from §IDX§ if present
      for (let p = 1; p <= Math.min(4, numPages); p++) {
        const page = await doc.getPage(p)
        const tc = await page.getTextContent()
        const raw: TextChunk[] = []
        for (const it of tc.items) {
          if ('str' in it && typeof it.str === 'string' && it.str.trim()) {
            raw.push({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width || 0, h: it.height || 8 })
          }
        }
        const joined = raw.map((r) => r.str).join(' ')
        if (!/§IDX§|\bindex\b/i.test(joined)) continue
        const lines = groupIntoVisualLines(raw)
        for (const l of lines) {
          const m = l.text.match(/^(\d{1,2})\s+(.+?)\s+(?:\d{1,3}\s+)?(\d{1,4})\s+(\d{1,3})$/)
          if (m) {
            const chNum = parseInt(m[1], 10)
            const qCount = parseInt(m[3], 10)
            const target = shifts[chNum - 1]
            if (target && !target.questionCountHint) {
              target.questionCountHint = qCount
            }
          }
        }
      }
    }

    const extractedSubs = await extractSubChaptersFromIndex(doc, pageOffset, 10)
    if (extractedSubs.length >= 3) {
      subChapters = extractedSubs
    }
  }

  // Fallback: if no outline, treat as single paper
  if (shifts.length === 0) {
    shifts.push({
      id: 'shift-1',
      title: file.name.replace(/\.pdf$/i, ''),
      startPage: 1,
      endPage: numPages,
    })
  }

  return {
    fileName: file.name,
    numPages,
    detectedExam,
    pdfKind,
    shifts,
    subChapters,
    rawBuffer,
    doc,
  }
}

interface PageVisualInfo {
  greenRects: Rect[]
  imageRects: Rect[]
  width: number
  height: number
}

async function extractPageVisuals(page: pdfjsLib.PDFPageProxy): Promise<PageVisualInfo> {
  const vp = page.getViewport({ scale: 1 })
  const greenRects: Rect[] = []
  const imageRects: Rect[] = []

  try {
    const ops = await page.getOperatorList()
    const OPS = pdfjsLib.OPS
    const stack: number[][] = []
    let ctm = [1, 0, 0, 1, 0, 0]
    let fillColor = ''

    for (let i = 0; i < ops.fnArray.length; i++) {
      const fn = ops.fnArray[i]
      const a = ops.argsArray[i]
      if (fn === OPS.save) {
        stack.push([...ctm])
      } else if (fn === OPS.restore) {
        ctm = stack.pop() || [1, 0, 0, 1, 0, 0]
      } else if (fn === OPS.transform) {
        ctm = multMatrix(ctm, a as number[])
      } else if (fn === OPS.setFillRGBColor) {
        if (typeof a[0] === 'string') {
          fillColor = a[0]
        } else if (a.length >= 3) {
          const r = Math.round((a[0] <= 1 ? a[0] * 255 : a[0]))
          const g = Math.round((a[1] <= 1 ? a[1] * 255 : a[1]))
          const b = Math.round((a[2] <= 1 ? a[2] * 255 : a[2]))
          fillColor = `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`
        }
      } else if (fn === OPS.constructPath) {
        if (fillColor && isGreenColor(fillColor)) {
          const bbox = a[2]
          if (bbox && bbox.length >= 4) {
            const p1 = applyPoint(ctm, bbox[0], bbox[1])
            const p2 = applyPoint(ctm, bbox[2], bbox[3])
            const x1 = Math.min(p1[0], p2[0])
            const y1 = Math.min(p1[1], p2[1])
            const x2 = Math.max(p1[0], p2[0])
            const y2 = Math.max(p1[1], p2[1])
            const w = x2 - x1
            const h = y2 - y1
            // Only keep option-sized highlight bands (skip full-page borders or tiny icons)
            if (w > 40 && h > 8 && h < 80) {
              greenRects.push({ x1, y1, x2, y2 })
            }
          }
        }
      } else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) {
        const p1 = applyPoint(ctm, 0, 0)
        const p2 = applyPoint(ctm, 1, 1)
        const x1 = Math.min(p1[0], p2[0])
        const y1 = Math.min(p1[1], p2[1])
        const x2 = Math.max(p1[0], p2[0])
        const y2 = Math.max(p1[1], p2[1])
        const w = x2 - x1
        const h = y2 - y1
        if (w > 28 && h > 22 && w < vp.width * 0.95 && h < vp.height * 0.85) {
          imageRects.push({ x1, y1, x2, y2 })
        }
      }
    }
  } catch {
    // operator list inspection optional
  }

  return { greenRects, imageRects, width: vp.width, height: vp.height }
}

async function cropPageRegionToDataUrl(
  page: pdfjsLib.PDFPageProxy,
  rect: Rect,
  scale = 1.8
): Promise<string | undefined> {
  try {
    const vp = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(vp.width)
    canvas.height = Math.ceil(vp.height)
    const ctx = canvas.getContext('2d')
    if (!ctx) return undefined
    await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise

    // Convert PDF bottom-left coords to Canvas top-left coords
    const sx = Math.max(0, Math.floor(rect.x1 * scale))
    const sy = Math.max(0, Math.floor(vp.height - rect.y2 * scale))
    const sw = Math.min(canvas.width - sx, Math.ceil((rect.x2 - rect.x1) * scale))
    const sh = Math.min(canvas.height - sy, Math.ceil((rect.y2 - rect.y1) * scale))
    if (sw < 20 || sh < 20) return undefined

    const out = document.createElement('canvas')
    out.width = sw
    out.height = sh
    const octx = out.getContext('2d')
    if (!octx) return undefined
    octx.fillStyle = '#ffffff'
    octx.fillRect(0, 0, sw, sh)
    octx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh)
    return out.toDataURL('image/jpeg', 0.82)
  } catch {
    return undefined
  }
}

function groupIntoVisualLines(chunks: TextChunk[]): { y: number; x1: number; x2: number; text: string; items: TextChunk[] }[] {
  if (chunks.length === 0) return []
  const sorted = [...chunks].sort((a, b) => b.y - a.y || a.x - b.x)
  const lines: { y: number; x1: number; x2: number; text: string; items: TextChunk[] }[] = []

  for (const c of sorted) {
    const existing = lines.find((l) => Math.abs(l.y - c.y) <= 4.5)
    if (existing) {
      existing.items.push(c)
      existing.x1 = Math.min(existing.x1, c.x)
      existing.x2 = Math.max(existing.x2, c.x + c.w)
    } else {
      lines.push({ y: c.y, x1: c.x, x2: c.x + c.w, text: '', items: [c] })
    }
  }

  for (const l of lines) {
    l.items.sort((a, b) => a.x - b.x)
    let text = ''
    for (let i = 0; i < l.items.length; i++) {
      const it = l.items[i]
      if (i > 0) {
        const prev = l.items[i - 1]
        const gap = it.x - (prev.x + prev.w)
        text += gap > 2.2 ? ' ' : ''
      }
      text += it.str
    }
    l.text = normalizePdfText(text)
  }

  return lines.sort((a, b) => b.y - a.y)
}

function isInsideRect(x: number, y: number, r: Rect, padX = 8, padY = 6): boolean {
  return x >= r.x1 - padX && x <= r.x2 + padX && y >= r.y1 - padY && y <= r.y2 + padY
}

/**
 * Dedicated parser for Chapterwise PYQ eBooks (e.g., Inspector Baba Maths / Reasoning / GK-GS)
 * Handles 2-column layout, 2x2 option grids without letter labels, ANSWER (a) / Ans.(a),
 * Smart Approach explanations, ● revision bullets, and [CBT-1 · Date, Shift] badges!
 */
async function parseChapterwisePdfRange(
  handle: LoadedPdfHandle,
  shift: PdfShiftRange,
  examId: ExamId,
  onProgress?: (pct: number, message: string) => void
): Promise<ParsedPaperShift> {
  const { doc } = handle
  const totalPages = shift.endPage - shift.startPage + 1
  const questions: Question[] = []
  const chapterSection =
    mapPdfSectionToExamSection(shift.subjectGroup || shift.title, examId) ||
    shift.subjectGroup ||
    shift.title.replace(/^\d{1,2}\.\s*/, '')

  for (let p = shift.startPage; p <= shift.endPage; p++) {
    const progress = Math.round(((p - shift.startPage) / Math.max(1, totalPages)) * 100)
    onProgress?.(progress, `Reading chapter page ${p} of ${shift.endPage}...`)

    const page = await doc.getPage(p)
    const tc = await page.getTextContent()
    const visuals = await extractPageVisuals(page)
    const midX = visuals.width / 2

    const allChunks: TextChunk[] = []
    for (const it of tc.items) {
      if ('str' in it && typeof it.str === 'string' && it.str.trim().length > 0) {
        allChunks.push({
          str: it.str,
          x: it.transform[4],
          y: it.transform[5],
          w: it.width || 0,
          h: it.height || 8,
        })
      }
    }
    if (allChunks.length === 0) continue

    // Ignore front/index/back matter pages
    const fullPageStr = allChunks.map((c) => c.str).join(' ')
    if (/§IDX\d?§|chapter-wise index|how to prepare with this ebook/i.test(fullPageStr)) continue

    // Split into left & right columns
    const columns: { chunks: TextChunk[]; colStart: number; colEnd: number }[] = [
      {
        chunks: allChunks.filter((c) => c.x < midX - 4),
        colStart: 28,
        colEnd: midX - 4,
      },
      {
        chunks: allChunks.filter((c) => c.x >= midX - 4),
        colStart: midX - 4,
        colEnd: visuals.width - 18,
      },
    ]

    const pendingCrops: { question: Question; rect: Rect }[] = []

    for (const col of columns) {
      if (col.chunks.length === 0) continue

      // Separate shift badges like "[CBT-1 · 13 Jun 2025, Shift-II]" so they don't pollute option text
      const shiftBadges: { text: string; y: number }[] = []
      const cleanChunks: TextChunk[] = []
      for (const c of col.chunks) {
        const s = c.str.trim()
        // Drop footers, headers, internal markers, telegram watermarks
        if (/^§[A-Za-z0-9]+§$/.test(s)) continue
        if (/^go\s+to\s+index$|^inspector baba|^page\s+no\.|^t\.me\/|^youtube\.com|^c\s+h\s+a\s+p\s+t\s+e\s+r$|^questions with answers|^for more such/i.test(s)) continue
        if (c.y < 30 && /inspector|page|index|telegram|youtube/i.test(s)) continue
        if (/^\[(?:CBT|NTPC|SSC|RRB|RRC)[^\]]{3,45}\]$/i.test(s)) {
          shiftBadges.push({ text: s.slice(1, -1).trim(), y: c.y })
          continue
        }
        // Skip big chapter banner digits/title (h > 14)
        if (c.h > 14) continue
        cleanChunks.push(c)
      }

      const lines = groupIntoVisualLines(cleanChunks)
      if (lines.length === 0) continue

      // Compute exact left edge of this column dynamically (works identically for left & right columns!)
      const actualColStart = Math.min(
        ...cleanChunks.filter((c) => c.y > 40 && c.y < visuals.height - 30).map((c) => c.x)
      )
      const colLeftEdge = Number.isFinite(actualColStart) ? actualColStart : col.colStart

      // Detect question start lines: standalone/leading number at left edge of column (e.g. "01 ...", "10 ...", "37 ...")
      // Ignore lines starting with ANSWER / Ans. / Smart Approach / ● / option-like continuation
      type QBlock = {
        num: number
        topY: number
        bottomY: number
        lines: typeof lines
      }
      const blocks: QBlock[] = []
      let cur: QBlock | null = null

      const flush = () => {
        if (cur) blocks.push(cur)
        cur = null
      }

      for (const l of lines) {
        const t = l.text
        if (!t) continue
        if (/^(?:go\s+to\s+index|inspector baba|for all important|join telegram|§)/i.test(t)) continue
        if (/^\d+\s+questions?\s*[·•]/i.test(t)) continue

        const firstItem = l.items[0]
        // Question number badges sit slightly indented inside the rounded pill (colLeftEdge + 4..18)
        // whereas continuation lines sit at colLeftEdge and option badges at colLeftEdge + 2..4
        const isNumberBadge =
          firstItem &&
          firstItem.x >= colLeftEdge + 4 &&
          firstItem.x <= colLeftEdge + 20 &&
          /^0?\d{1,4}$/.test(firstItem.str.trim())
        const isAnsLine = /^(?:ANSWER|Ans\.?)\s*\(?([a-dA-D])\)?/i.test(t)

        if (isNumberBadge && !isAnsLine && !/^Smart Approach|^●/i.test(t)) {
          const prevHasAns =
            !cur || cur.lines.some((cl) => /^(?:ANSWER|Ans\.?)\s*\(?[a-dA-D]\)?/i.test(cl.text))
          const qNum = parseInt(firstItem.str.trim(), 10)
          const rest = normalizePdfText(l.items.slice(1).map((i) => i.str).join(' '))
          // Start a new block if previous block already finished (has ANSWER/Ans.), or no current block yet
          // Also ignore math lines like "30 × 3 = 90" when inside Smart Approach
          const looksLikeMathCalc = /^[×÷+\-−=⇒]/.test(rest)
          if (prevHasAns && !looksLikeMathCalc && (rest.length >= 2 || blocks.length === 0)) {
            flush()
            cur = {
              num: qNum,
              topY: l.y + 8,
              bottomY: l.y - 8,
              lines: [
                {
                  ...l,
                  text: rest,
                  items: l.items.slice(1),
                },
              ],
            }
            continue
          }
        }

        if (cur) {
          cur.lines.push(l)
          cur.bottomY = Math.min(cur.bottomY, l.y - 8)
        }
      }
      flush()

      // Parse each question block
      for (const blk of blocks) {
        // Sub-chapter question-number filtering (e.g. Dance = 01..33, Music = 34..65)
        if (shift.qStart !== undefined && blk.num < shift.qStart) continue
        if (shift.qEnd !== undefined && blk.num > shift.qEnd) continue

        const ansLineIdx = blk.lines.findIndex((l) =>
          /^(?:ANSWER|Ans\.?)\s*\(?([a-dA-D])\)?/i.test(l.text)
        )
        if (ansLineIdx === -1) continue

        const ansLine = blk.lines[ansLineIdx].text
        const ansMatch = ansLine.match(/^(?:ANSWER|Ans\.?)\s*\(?([a-dA-D])\)?\s*(.*)$/i)
        if (!ansMatch) continue

        const correctAnswer = ansMatch[1].toUpperCase() as OptionKey
        const ansTrailing = normalizePdfText(ansMatch[2] || '')

        // Extract explanation / Smart Approach / ● extra bullet
        const afterAnsLines = blk.lines.slice(ansLineIdx + 1)
        const explanationParts: string[] = []
        const extraParts: string[] = []
        let inExtra = false

        // GK/GS puts explanation right after "Ans.(a)" on the same line
        if (/^Ans\.?\s*\(/i.test(ansLine) && ansTrailing) {
          explanationParts.push(ansTrailing)
        }

        for (const al of afterAnsLines) {
          const txt = al.text
          if (!txt) continue
          if (txt.startsWith('●')) {
            inExtra = true
            extraParts.push(txt.replace(/^●\s*/, ''))
          } else if (/^Smart Approach\s*/i.test(txt)) {
            inExtra = false
            explanationParts.push(txt.replace(/^Smart Approach\s*/i, ''))
          } else if (inExtra) {
            extraParts.push(txt)
          } else {
            explanationParts.push(txt)
          }
        }

        // Everything before ANSWER / Ans. line is stem + 4 options!
        const beforeAnsLines = blk.lines.slice(0, ansLineIdx)
        const optionColSplitX = colLeftEdge + (col.colEnd - colLeftEdge) * 0.48
        const stripOptBadge = (s: string, k: string) =>
          s.replace(new RegExp(`^\\(?${k}\\)?[.)\\s]+`, 'i'), '').trim() || s

        const splitLineIntoGridCells = (
          line: (typeof beforeAnsLines)[number]
        ): { left: string; right: string } | null => {
          const leftItems = line.items.filter((i) => i.x < optionColSplitX - 6)
          const rightItems = line.items.filter((i) => i.x >= optionColSplitX - 6)
          if (leftItems.length > 0 && rightItems.length > 0) {
            return {
              left: normalizePdfText(leftItems.map((i) => i.str).join(' ')),
              right: normalizePdfText(rightItems.map((i) => i.str).join(' ')),
            }
          }
          return null
        }

        let stemLines = beforeAnsLines
        let builtOptions: QuestionOption[] = []

        // Case 1: Locate exact Inspector Baba circular badge rows ('a'/'b' row & 'c'/'d' row) — supports multi-line wrapped options!
        const aLineIdx = beforeAnsLines.findIndex(
          (l) => l.items[0]?.str.trim() === 'a' && l.items[0].x <= colLeftEdge + 12
        )
        const cLineIdx =
          aLineIdx >= 0
            ? beforeAnsLines.findIndex(
                (l, i) => i > aLineIdx && l.items[0]?.str.trim() === 'c' && l.items[0].x <= colLeftEdge + 12
              )
            : -1

        if (aLineIdx >= 1 && cLineIdx > aLineIdx) {
          stemLines = beforeAnsLines.slice(0, aLineIdx)
          const row1Lines = beforeAnsLines.slice(aLineIdx, cLineIdx)
          const row2Lines = beforeAnsLines.slice(cLineIdx)
          const collectPair = (rLines: typeof beforeAnsLines, leftK: string, rightK: string) => {
            const leftParts: string[] = []
            const rightParts: string[] = []
            for (const ln of rLines) {
              const lIts = ln.items.filter((i) => i.x < optionColSplitX - 6)
              const rIts = ln.items.filter((i) => i.x >= optionColSplitX - 6)
              if (lIts.length) leftParts.push(normalizePdfText(lIts.map((i) => i.str).join(' ')))
              if (rIts.length) rightParts.push(normalizePdfText(rIts.map((i) => i.str).join(' ')))
            }
            return {
              left: stripOptBadge(normalizePdfText(leftParts.join(' ')), leftK),
              right: stripOptBadge(normalizePdfText(rightParts.join(' ')), rightK),
            }
          }
          const ab = collectPair(row1Lines, 'a', 'b')
          const cd = collectPair(row2Lines, 'c', 'd')
          if (ab.left && ab.right && cd.left && cd.right) {
            builtOptions = [
              { key: 'A', text: ab.left },
              { key: 'B', text: ab.right },
              { key: 'C', text: cd.left },
              { key: 'D', text: cd.right },
            ]
          }
        }

        // Case 2: Explicit stacked A./B./C./D. or (a)/(b)/(c)/(d) options
        if (builtOptions.length !== 4) {
          const explicitOpts: { key: OptionKey; text: string }[] = []
          const explicitStartIdx = beforeAnsLines.findIndex((l) => /^\(?[a-dA-D]\)?[.)]\s+/.test(l.text))
          if (explicitStartIdx >= 1) {
            for (const l of beforeAnsLines.slice(explicitStartIdx)) {
              const m = l.text.match(/^\(?([a-dA-D])\)?[.)]\s*(.*)$/)
              if (m) explicitOpts.push({ key: m[1].toUpperCase() as OptionKey, text: normalizePdfText(m[2]) })
            }
          }
          if (explicitOpts.length === 4) {
            stemLines = beforeAnsLines.slice(0, explicitStartIdx)
            builtOptions = explicitOpts
          }
        }

        // Case 3: Fallback 2x2 coordinate grid (last 2 rows before ANSWER)
        if (builtOptions.length !== 4 && beforeAnsLines.length >= 2) {
          const r1 = splitLineIntoGridCells(beforeAnsLines[beforeAnsLines.length - 2])
          const r2 = splitLineIntoGridCells(beforeAnsLines[beforeAnsLines.length - 1])
          if (r1 && r2) {
            stemLines = beforeAnsLines.slice(0, beforeAnsLines.length - 2)
            builtOptions = [
              { key: 'A', text: stripOptBadge(r1.left, 'a') },
              { key: 'B', text: stripOptBadge(r1.right, 'b') },
              { key: 'C', text: stripOptBadge(r2.left, 'c') },
              { key: 'D', text: stripOptBadge(r2.right, 'd') },
            ]
          } else if (beforeAnsLines.length >= 5) {
            const last4 = beforeAnsLines.slice(-4)
            stemLines = beforeAnsLines.slice(0, beforeAnsLines.length - 4)
            builtOptions = OPTION_KEYS.map((k, idx) => ({
              key: k,
              text: stripOptBadge(last4[idx].text, k.toLowerCase()),
            }))
          }
        }

        // Cross-check if ANSWER (a) <val> gives an exact text answer to clean any rare edge case
        const qText = normalizePdfText(stemLines.map((l) => l.text).join(' '))
        if (!qText || builtOptions.length !== 4) continue

        // Find matching shift badge inside this question's Y band
        const badge = shiftBadges.find(
          (b) => b.y <= blk.topY + 6 && b.y >= blk.bottomY - 6
        )

        const explanationText = normalizePdfText(explanationParts.join(' '))
        const extraNote = normalizePdfText(extraParts.join(' '))
        const isMathsSmart = /^Smart Approach/i.test(afterAnsLines[0]?.text || '')

        const qObj: Question = {
          id: `${shift.id}-q${blk.num}-${Math.random().toString(36).slice(2, 6)}`,
          number: blk.num,
          text: qText,
          options: builtOptions,
          correctAnswer,
          explanation: explanationText || undefined,
          shortcut: isMathsSmart ? explanationText : undefined,
          extraNote: extraNote || undefined,
          section: chapterSection,
          topic: shift.title.replace(/^\d{1,2}\.\s*/, ''),
          sourcePage: p,
          shiftName: shift.title,
          sourceShiftDate: badge?.text,
          answerSource: 'pdf-text',
        }

        // Detect embedded Reasoning/Geometry diagrams inside this question block
        const hasImg = visuals.imageRects.some(
          (ir) =>
            ir.x1 >= col.colStart - 10 &&
            ir.x2 <= col.colEnd + 10 &&
            ir.y2 <= blk.topY + 14 &&
            ir.y1 >= blk.bottomY - 10
        )
        if (hasImg) {
          pendingCrops.push({
            question: qObj,
            rect: {
              x1: Math.max(8, col.colStart - 4),
              y1: Math.max(12, blk.bottomY - 6),
              x2: Math.min(visuals.width - 8, col.colEnd + 4),
              y2: Math.min(visuals.height - 12, blk.topY + 8),
            },
          })
        }

        questions.push(qObj)
      }
    }

    // Render cropped diagrams if any exist on this page
    if (pendingCrops.length > 0) {
      for (const pc of pendingCrops) {
        const imgUrl = await cropPageRegionToDataUrl(page, pc.rect, 1.7)
        if (imgUrl) pc.question.imageDataUrl = imgUrl
      }
    }
  }

  onProgress?.(100, `Extracted ${questions.length} chapterwise PYQs!`)

  return {
    id: shift.id,
    title: shift.title,
    questionCount: questions.length,
    answeredCount: questions.filter((q) => Boolean(q.correctAnswer)).length,
    questions,
  }
}

/**
 * Step 2: Parse a specific shift OR chapterwise PYQ book range from a PDF
 */
export async function parsePdfShift(
  handle: LoadedPdfHandle,
  shift: PdfShiftRange,
  examId: ExamId,
  onProgress?: (pct: number, message: string) => void
): Promise<ParsedPaperShift> {
  // Fast path: dedicated chapterwise PYQ eBook parser
  if (handle.pdfKind === 'chapterwise-book') {
    const chRes = await parseChapterwisePdfRange(handle, shift, examId, onProgress)
    if (chRes.questions.length > 0) return chRes
  }

  const { doc } = handle
  const totalPages = shift.endPage - shift.startPage + 1
  const questions: Question[] = []
  let currentSection = ''
  let qCounter = 0

  // Helper to detect structured 2-column layout (QMaths compilation format)
  for (let p = shift.startPage; p <= shift.endPage; p++) {
    const progress = Math.round(((p - shift.startPage) / Math.max(1, totalPages)) * 100)
    onProgress?.(progress, `Scanning page ${p} of ${shift.endPage}...`)

    const page = await doc.getPage(p)
    const tc = await page.getTextContent()
    const visuals = await extractPageVisuals(page)
    const midX = visuals.width / 2

    const chunks: TextChunk[] = []
    for (const it of tc.items) {
      if ('str' in it && typeof it.str === 'string' && it.str.trim().length > 0) {
        chunks.push({
          str: it.str,
          x: it.transform[4],
          y: it.transform[5],
          w: it.width || 0,
          h: it.height || 8,
        })
      }
    }

    if (chunks.length === 0) continue

    // Gather checkmark glyphs (✓ / ✔) positions for extra confirmation
    const checkMarks = chunks.filter((c) => /^[✓✔]$/.test(c.str.trim()))
    const cleanChunks = chunks.filter((c) => !/^[✓✔]$/.test(c.str.trim()))

    // Detect if this page is a 2-column question sheet (Q-markers appear on both sides of midX)
    const qMarkersLeft = cleanChunks.filter((c) => /^Q\.?\s*\d{1,3}$/i.test(c.str.trim()) && c.x < midX - 20)
    const qMarkersRight = cleanChunks.filter((c) => /^Q\.?\s*\d{1,3}$/i.test(c.str.trim()) && c.x >= midX - 20)
    const isTwoCol = qMarkersLeft.length >= 1 && qMarkersRight.length >= 1

    // Partition into columns (skip page headers/footers)
    const headerFloor = visuals.height - 34
    const footerCeil = 28

    const contentChunks = cleanChunks.filter((c) => {
      if (c.y > headerFloor && /paper set|page \d+|blackbook|qmaths/i.test(c.str)) return false
      if (c.y < footerCeil && /blackbook|qmaths|download|page \d+/i.test(c.str)) return false
      // Ignore standalone watermarks
      if (/^(blackbook|rank\.qmaths\.in|qmaths)$/i.test(c.str.trim())) return false
      return true
    })

    // Detect page-level section header if present near top
    const topBanner = contentChunks
      .filter((c) => c.y > visuals.height - 78)
      .map((c) => c.str.trim())
      .join(' ')
    if (/\b(quant|mathematics|reasoning|general awareness|english|general science)\b/i.test(topBanner) && topBanner.length < 160) {
      const m = topBanner.match(/(quantitative aptitude|mathematics|quant|general intelligence\s*&?\s*reasoning|reasoning|general awareness(?:\s*&\s*current affairs)?|general science|english(?: language| comprehension)?)/i)
      if (m) currentSection = mapPdfSectionToExamSection(m[1], examId)
    }

    const columns: TextChunk[][] = isTwoCol
      ? [
          contentChunks.filter((c) => c.x < midX - 8),
          contentChunks.filter((c) => c.x >= midX - 8),
        ]
      : [contentChunks]

    // Cache rendered canvas ONLY if we actually need to crop an image question on this page
    let pageNeedsImageCrop = false
    const pendingCrops: { question: Question; rect: Rect }[] = []

    for (const colChunks of columns) {
      const lines = groupIntoVisualLines(colChunks)
      // Segment lines into question blocks starting with Q<num> / <num>.
      type VisualBlock = {
        num: number
        sectionHint: string
        topY: number
        bottomY: number
        x1: number
        x2: number
        lines: typeof lines
      }
      let curBlock: VisualBlock | null = null
      const blocks: VisualBlock[] = []

      const flush = () => {
        if (curBlock) blocks.push(curBlock)
        curBlock = null
      }

      for (const line of lines) {
        const t = line.text
        if (!t) continue
        if (/^(paper set \d+|index —|more from qmaths|blackbook)/i.test(t)) continue

        // Standalone section heading inside column
        if (
          /^(quant|quantitative aptitude|mathematics|maths|reasoning|general intelligence(?:\s*&\s*reasoning)?|general awareness(?:\s*&\s*current affairs)?|general science|english(?: language| comprehension)?)$/i.test(t)
        ) {
          flush()
          currentSection = mapPdfSectionToExamSection(t, examId)
          continue
        }

        // Q-marker formats: "Q1 Quant", "Q.12 ...", "Q 5 ...", "1. ..." (only if options follow or Q-prefix exists)
        const qMatch = t.match(/^(?:Q\.?\s*(\d{1,3}))(?:\s+(Quant|Quantitative Aptitude|Maths|Mathematics|Reasoning|GA|General Awareness|Science|General Science|English))?\s*(.*)$/i)
        if (qMatch) {
          flush()
          const qNum = parseInt(qMatch[1], 10)
          const secHint = qMatch[2] ? mapPdfSectionToExamSection(qMatch[2], examId) : currentSection
          curBlock = {
            num: qNum,
            sectionHint: secHint,
            topY: line.y + 10,
            bottomY: line.y - 10,
            x1: isTwoCol ? (line.x1 < midX ? 22 : midX - 2) : 20,
            x2: isTwoCol ? (line.x1 < midX ? midX - 6 : visuals.width - 18) : visuals.width - 20,
            lines: [{ ...line, text: qMatch[3]?.trim() || '' }],
          }
          continue
        }

        if (curBlock) {
          curBlock.lines.push(line)
          curBlock.bottomY = Math.min(curBlock.bottomY, line.y - 8)
        }
      }
      flush()

      // Convert each block into a structured Question
      for (const blk of blocks) {
        const stemParts: string[] = []
        const options: { key: OptionKey; textParts: string[]; y: number; x: number; xEnd: number }[] = []
        let curOpt: (typeof options)[0] | null = null
        let detectedAns: OptionKey | null = null
        let ansSource: Question['answerSource'] | undefined

        for (const l of blk.lines) {
          const text = l.text.trim()
          if (!text) continue

          // Check inline answer text if present (e.g. "Ans: B", "Answer: (C)")
          const ansTextMatch = text.match(/^(?:ans(?:wer)?|correct(?:\s+option|\s+answer)?)\s*[:.\-]\s*\(?([A-D1-4])\)?/i)
          if (ansTextMatch) {
            const raw = ansTextMatch[1].toUpperCase()
            detectedAns = (['1', '2', '3', '4'].includes(raw) ? OPTION_KEYS[parseInt(raw, 10) - 1] : raw) as OptionKey
            ansSource = 'pdf-text'
            continue
          }

          // Check option line start: "A. ...", "(A) ...", "A) ...", "1. ..." (when A-D not used)
          const optMatch = text.match(/^(?:\(([A-D])\)|([A-D])[.)])\s*(.*)$/)
          if (optMatch) {
            const key = (optMatch[1] || optMatch[2]) as OptionKey
            // Make sure options are in order A->B->C->D to avoid treating statement "(A)..." inside question stem as option!
            const expectedIdx = options.length
            const keyIdx = OPTION_KEYS.indexOf(key)
            if (keyIdx === expectedIdx || (expectedIdx === 0 && key === 'A' && !/successive|statements?:|schemes/i.test(stemParts.join(' ').slice(-60)))) {
              curOpt = { key, textParts: [optMatch[3].trim()], y: l.y, x: l.x1, xEnd: l.x2 }
              options.push(curOpt)
              continue
            }
          }

          if (curOpt) {
            curOpt.textParts.push(text)
          } else {
            stemParts.push(text)
          }
        }

        // Handle edge case where question stem ALSO contains "(A) ... (B) ... (C) ... (D) ..." statements before actual "A. ... B. ... C. ... D. ..." options!
        // Re-scan if we got > 4 or weird options by checking ONLY the last 4 A/B/C/D lines in block
        let finalStemLines = stemParts
        let finalOpts = options
        if (options.length !== 4) {
          const optIdx: { i: number; key: OptionKey; rest: string; y: number; x: number; xEnd: number }[] = []
          blk.lines.forEach((l, i) => {
            const m = l.text.trim().match(/^([A-D])\.\s*(.*)$/)
            if (m) optIdx.push({ i, key: m[1] as OptionKey, rest: m[2].trim(), y: l.y, x: l.x1, xEnd: l.x2 })
          })
          if (optIdx.length >= 4) {
            const last4 = optIdx.slice(-4)
            if (last4.map((o) => o.key).join('') === 'ABCD') {
              finalStemLines = blk.lines
                .slice(0, last4[0].i)
                .map((l) => l.text.trim())
                .filter(Boolean)
              finalOpts = last4.map((o, idx) => {
                const nextI = idx < 3 ? last4[idx + 1].i : blk.lines.length
                const extra = blk.lines
                  .slice(o.i + 1, nextI)
                  .map((l) => l.text.trim())
                  .filter((s) => s && !/^ans(?:wer)?[:.]/i.test(s))
                return {
                  key: o.key,
                  textParts: [o.rest, ...extra].filter(Boolean),
                  y: o.y,
                  x: o.x,
                  xEnd: o.xEnd,
                }
              })
            }
          }
        }

        // Match green highlight rectangle or checkmark glyph to exact option!
        if (!detectedAns && finalOpts.length > 0) {
          // 1. Check PDF green highlight rectangles (#ecfdf5 etc.)
          for (const opt of finalOpts) {
            const hitRect = visuals.greenRects.some((r) => isInsideRect(opt.x + 12, opt.y + 3, r, 14, 8))
            if (hitRect) {
              detectedAns = opt.key
              ansSource = 'pdf-highlight'
              break
            }
          }
          // 2. Fallback: Check ✓ glyph inside same column and vertical band as option
          if (!detectedAns) {
            for (const opt of finalOpts) {
              const hitTick = checkMarks.some(
                (cm) => cm.x >= blk.x1 - 5 && cm.x <= blk.x2 + 12 && Math.abs(cm.y - opt.y) <= 8
              )
              if (hitTick) {
                detectedAns = opt.key
                ansSource = 'pdf-highlight'
                break
              }
            }
          }
        }

        const qText = normalizePdfText(finalStemLines.join(' '))
        const builtOptions: QuestionOption[] = finalOpts.map((o) => ({
          key: o.key,
          text: normalizePdfText(o.textParts.join(' ')) || o.key,
        }))

        // Detect whether this question has an embedded diagram/equation image inside its bounds
        const hasEmbeddedImage = visuals.imageRects.some(
          (ir) => ir.x1 >= blk.x1 - 12 && ir.x2 <= blk.x2 + 12 && ir.y2 <= blk.topY + 18 && ir.y1 >= blk.bottomY - 18
        )
        const looksMissingText =
          !qText ||
          qText.length < 4 ||
          builtOptions.every((o) => /^[A-D]\.?$/.test(o.text.trim()))

        if (builtOptions.length < 2 && !hasEmbeddedImage && !looksMissingText) continue

        // Ensure 4 options exist so CBT UI is uniform
        if (builtOptions.length < 4) {
          for (const k of OPTION_KEYS) {
            if (!builtOptions.some((o) => o.key === k)) {
              builtOptions.push({ key: k, text: `Option ${k}` })
            }
          }
          builtOptions.sort((a, b) => OPTION_KEYS.indexOf(a.key) - OPTION_KEYS.indexOf(b.key))
        }

        qCounter++
        const sec =
          blk.sectionHint ||
          classifyQuestionSection(
            qText,
            builtOptions.map((o) => o.text).join(' '),
            examId
          )

        const qObj: Question = {
          id: `${shift.id}-q${qCounter}-${Math.random().toString(36).slice(2, 6)}`,
          number: blk.num || qCounter,
          text: qText || `Refer to the question image below (Q.${blk.num || qCounter}).`,
          options: builtOptions,
          correctAnswer: detectedAns,
          section: sec,
          sourcePage: p,
          shiftName: shift.title,
          answerSource: ansSource,
        }

        if (hasEmbeddedImage || looksMissingText) {
          pageNeedsImageCrop = true
          pendingCrops.push({
            question: qObj,
            rect: {
              x1: Math.max(8, blk.x1 - 4),
              y1: Math.max(12, blk.bottomY - 12),
              x2: Math.min(visuals.width - 8, blk.x2 + 6),
              y2: Math.min(visuals.height - 12, blk.topY + 12),
            },
          })
        }

        questions.push(qObj)
      }
    }

    // Crop embedded diagram/equation images for this page
    if (pageNeedsImageCrop && pendingCrops.length > 0) {
      for (const pc of pendingCrops) {
        const imgUrl = await cropPageRegionToDataUrl(page, pc.rect, 1.7)
        if (imgUrl) {
          pc.question.imageDataUrl = imgUrl
        }
      }
    }
  }

  // Fallback generic parser if PDF wasn't Q<num> formatted (e.g., SSC standard "1. ... (a) ... (b) ..." or plain paragraphs)
  if (questions.length < 3) {
    onProgress?.(60, 'Trying flexible text-layout parser...')
    let fullText = ''
    for (let p = shift.startPage; p <= shift.endPage; p++) {
      const page = await doc.getPage(p)
      const tc = await page.getTextContent()
      const chunks: TextChunk[] = []
      for (const it of tc.items) {
        if ('str' in it && typeof it.str === 'string' && it.str.trim().length > 0) {
          chunks.push({
            str: it.str,
            x: it.transform[4],
            y: it.transform[5],
            w: it.width || 0,
            h: it.height || 8,
          })
        }
      }
      const lines = groupIntoVisualLines(chunks)
      fullText += lines.map((l) => l.text).join('\n') + '\n'
    }
    const textParsed = parseQuestionsFromText(fullText, examId, shift.title)
    if (textParsed.length > questions.length) {
      questions.length = 0
      questions.push(...textParsed)
    }
  }

  onProgress?.(100, `Extracted ${questions.length} questions!`)

  // Re-number sequentially if duplicated
  const uniqueNums = new Set(questions.map((q) => q.number))
  if (uniqueNums.size < questions.length * 0.8) {
    questions.forEach((q, idx) => {
      q.number = idx + 1
    })
  }

  return {
    id: shift.id,
    title: shift.title,
    examDate: shift.examDate,
    examTime: shift.examTime,
    questionCount: questions.length,
    answeredCount: questions.filter((q) => Boolean(q.correctAnswer)).length,
    questions,
  }
}

/**
 * Parse questions from raw text / Markdown / copied PDF text (supports BOTH with and without answers + trailing Answer Key table!)
 */
export function parseQuestionsFromText(
  rawText: string,
  examId: ExamId,
  shiftName = 'Uploaded Paper'
): Question[] {
  const text = rawText.replace(/\r\n/g, '\n').replace(/\u00a0/g, ' ')

  // Separate trailing Answer Key block if present
  let bodyText = text
  let answerKeyMap: Record<number, OptionKey> = {}
  const keySectionMatch = text.search(/\n\s*(?:ANSWER\s*KEY|ANSWERS|SOLUTIONS?\s*(?:&|AND)?\s*KEY|OFFICIAL\s+ANSWER\s+KEY)\s*\n/i)
  if (keySectionMatch > text.length * 0.35) {
    bodyText = text.slice(0, keySectionMatch)
    answerKeyMap = parseAnswerKeyText(text.slice(keySectionMatch))
  }

  const lines = bodyText.split('\n').map((l) => l.trim()).filter(Boolean)
  const questions: Question[] = []

  interface DraftQ {
    number: number
    stem: string[]
    options: { key: OptionKey; text: string }[]
    correctAnswer: OptionKey | null
    explanation: string
    section: string
  }

  let cur: DraftQ | null = null
  let currentSection = ''
  let inExplanation = false

  const flush = () => {
    if (!cur) return
    const qText = normalizePdfText(cur.stem.join(' '))
    if (qText && cur.options.length >= 2) {
      for (const k of OPTION_KEYS) {
        if (!cur.options.some((o) => o.key === k)) {
          cur.options.push({ key: k, text: `Option ${k}` })
        }
      }
      cur.options.sort((a, b) => OPTION_KEYS.indexOf(a.key) - OPTION_KEYS.indexOf(b.key))
      const ans = cur.correctAnswer || answerKeyMap[cur.number] || null
      questions.push({
        id: `txt-q${cur.number}-${Math.random().toString(36).slice(2, 6)}`,
        number: cur.number,
        text: qText,
        options: cur.options.slice(0, 4).map((o) => ({ key: o.key, text: normalizePdfText(o.text) })),
        correctAnswer: ans,
        answerSource: cur.correctAnswer ? 'pdf-text' : answerKeyMap[cur.number] ? 'answer-key' : undefined,
        explanation: cur.explanation.trim() || undefined,
        section:
          cur.section ||
          classifyQuestionSection(qText, cur.options.map((o) => o.text).join(' '), examId, questions.length),
        shiftName,
      })
    }
    cur = null
    inExplanation = false
  }

  const keyNormalize = (raw: string): OptionKey => {
    const u = raw.toUpperCase()
    if (u === '1') return 'A'
    if (u === '2') return 'B'
    if (u === '3') return 'C'
    if (u === '4') return 'D'
    return u as OptionKey
  }

  for (const line of lines) {
    // Section header detection
    if (
      /^(?:SECTION|PART)\s*[-:A-Z0-9]*\s*[:\-–]?\s*(mathematics|quant(?:itative aptitude)?|general intelligence(?:\s*&\s*reasoning)?|reasoning|general awareness(?:\s*&\s*current affairs)?|general science|english(?: language| comprehension)?)/i.test(
        line
      )
    ) {
      flush()
      currentSection = mapPdfSectionToExamSection(line, examId)
      continue
    }

    // Inline explanation line
    const expMatch = line.match(/^(?:exp(?:lanation)?|sol(?:ution)?|hint)\s*[:.\-]\s*(.+)$/i)
    if (expMatch && cur) {
      cur.explanation += (cur.explanation ? ' ' : '') + expMatch[1]
      inExplanation = true
      continue
    }

    // Inline answer line
    const ansMatch = line.match(/^(?:ans(?:wer)?|correct(?:\s+option|\s+answer)?)\s*[:.\-]\s*\(?([A-Da-d1-4])\)?/i)
    if (ansMatch && cur) {
      cur.correctAnswer = keyNormalize(ansMatch[1])
      inExplanation = false
      continue
    }

    // New Question start: "Q.1 ...", "Q1. ...", "1. ...", "1) ..."
    const qStart = line.match(/^(?:Q(?:uestion)?\.?\s*)?(\d{1,3})\s*[.):\-]\s+(.+)$/i)
    if (qStart) {
      const num = parseInt(qStart[1], 10)
      const isOptionNum = cur && cur.options.length < 4 && !/^(?:Q|Question)/i.test(line) && num >= 1 && num <= 4 && cur.number !== num && num === cur.options.length + 1
      if (isOptionNum && cur) {
        // Numeric option like "1. 500"
        const isStar = /\*\s*$/.test(qStart[2])
        const optText = qStart[2].replace(/\*\s*$/, '').trim()
        const k = keyNormalize(String(num))
        cur.options.push({ key: k, text: optText })
        if (isStar) cur.correctAnswer = k
        continue
      }
      flush()
      cur = {
        number: num,
        stem: [qStart[2]],
        options: [],
        correctAnswer: null,
        explanation: '',
        section: currentSection,
      }
      continue
    }

    // Option lines — supports BOTH single-line "(A) foo (B) bar (C) baz (D) qux" and one-per-line
    if (cur) {
      const multiOpt = [...line.matchAll(/(?:^|\s)\(?([A-Da-d])\)?[.)]\s+/g)]
      if (multiOpt.length >= 2) {
        for (let i = 0; i < multiOpt.length; i++) {
          const m = multiOpt[i]
          const k = m[1].toUpperCase() as OptionKey
          const start = (m.index ?? 0) + m[0].length
          const end = i + 1 < multiOpt.length ? (multiOpt[i + 1].index ?? line.length) : line.length
          let val = line.slice(start, end).trim()
          const isStar = /\*\s*$/.test(val) || /\[✓\]|\(correct\)/i.test(val)
          val = val.replace(/\*\s*$|\[✓\]|\(correct\)/gi, '').trim()
          if (OPTION_KEYS.includes(k) && !cur.options.some((o) => o.key === k)) {
            cur.options.push({ key: k, text: val })
            if (isStar) cur.correctAnswer = k
          }
        }
        continue
      }

      const singleOpt = line.match(/^\(?([A-Da-d])\)?[.)]\s*(.+)$/)
      if (singleOpt && (cur.options.length < 4 || cur.options.some((o) => o.key === singleOpt[1].toUpperCase()) === false)) {
        const k = singleOpt[1].toUpperCase() as OptionKey
        let val = singleOpt[2].trim()
        const isStar = /\*\s*$/.test(val) || /\[✓\]|✓|\(correct\)/i.test(val)
        val = val.replace(/\*\s*$|\[✓\]|✓|\(correct\)/gi, '').trim()
        if (cur.options.length === 0 && k !== 'A') {
          cur.stem.push(line)
        } else {
          cur.options.push({ key: k, text: val })
          if (isStar) cur.correctAnswer = k
        }
        continue
      }

      if (inExplanation) {
        cur.explanation += ' ' + line
      } else if (cur.options.length === 0) {
        cur.stem.push(line)
      } else {
        cur.options[cur.options.length - 1].text += ' ' + line
      }
    }
  }
  flush()

  return questions
}

/**
 * Parse compact or tabular Answer Keys like:
 * "1. A  2. C  3. B", "1-A, 2-D", "Q1: 2", JSON {"1":"B"}, CSV "1,B"
 */
export function parseAnswerKeyText(raw: string): Record<number, OptionKey> {
  const map: Record<number, OptionKey> = {}
  const norm = (v: string): OptionKey | null => {
    const u = v.trim().toUpperCase()
    if (['A', 'B', 'C', 'D'].includes(u)) return u as OptionKey
    if (u === '1') return 'A'
    if (u === '2') return 'B'
    if (u === '3') return 'C'
    if (u === '4') return 'D'
    return null
  }

  // Try JSON
  try {
    const parsed = JSON.parse(raw)
    if (typeof parsed === 'object' && parsed !== null) {
      for (const [k, v] of Object.entries(parsed)) {
        const n = parseInt(k.replace(/\D/g, ''), 10)
        const opt = norm(String(v))
        if (!isNaN(n) && opt) map[n] = opt
      }
      if (Object.keys(map).length > 0) return map
    }
  } catch {
    // not JSON
  }

  // Regex matching pairs: "1.A", "Q1: B", "1 - (C)", "1,2", "1 D"
  const re = /(?:Q\.?\s*)?(\d{1,3})\s*[:.,\-–=\s)]\s*\(?([A-Da-d1-4])\)?(?=\s|,|;|\||$|\n)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(raw)) !== null) {
    const n = parseInt(m[1], 10)
    const opt = norm(m[2])
    if (n >= 1 && n <= 500 && opt) {
      map[n] = opt
    }
  }
  return map
}

/**
 * Parse JSON or CSV question banks cleanly
 */
export function parseStructuredFile(content: string, fileName: string, examId: ExamId): Question[] {
  const lower = fileName.toLowerCase()
  if (lower.endsWith('.json')) {
    try {
      const parsed = JSON.parse(content)
      const arr = Array.isArray(parsed) ? parsed : parsed.questions || []
      return arr
        .map((item: Record<string, unknown>, idx: number): Question => {
          const optsRaw = item.options as Record<string, string> | string[] | QuestionOption[] | undefined
          let options: QuestionOption[] = []
          if (Array.isArray(optsRaw)) {
            options = optsRaw.slice(0, 4).map((o, oi) =>
              typeof o === 'string'
                ? { key: OPTION_KEYS[oi], text: o }
                : { key: ((o.key || OPTION_KEYS[oi]).toUpperCase() as OptionKey), text: String(o.text || '') }
            )
          } else if (optsRaw && typeof optsRaw === 'object') {
            options = OPTION_KEYS.map((k) => ({ key: k, text: String(optsRaw[k] || optsRaw[k.toLowerCase()] || '') }))
          }
          const ansRaw = String(item.correctAnswer ?? item.answer ?? item.ans ?? '').trim().toUpperCase()
          const ans: OptionKey | null = ['A', 'B', 'C', 'D'].includes(ansRaw)
            ? (ansRaw as OptionKey)
            : ['1', '2', '3', '4'].includes(ansRaw)
              ? OPTION_KEYS[parseInt(ansRaw, 10) - 1]
              : null
          const qText = String(item.text ?? item.question ?? '')
          return {
            id: String(item.id || `json-q${idx + 1}`),
            number: Number(item.number || idx + 1),
            text: qText,
            options,
            correctAnswer: ans,
            explanation: item.explanation ? String(item.explanation) : undefined,
            shortcut: item.shortcut ? String(item.shortcut) : undefined,
            section: item.section
              ? String(item.section)
              : classifyQuestionSection(qText, options.map((o) => o.text).join(' '), examId, idx, arr.length),
            topic: item.topic ? String(item.topic) : undefined,
            answerSource: ans ? 'answer-key' : undefined,
          }
        })
        .filter((q: Question) => q.text.trim().length > 0)
    } catch {
      return []
    }
  }

  if (lower.endsWith('.csv')) {
    const lines = content.split(/\r?\n/).filter((l) => l.trim())
    if (lines.length < 2) return []
    const parseCsvLine = (line: string): string[] => {
      const out: string[] = []
      let cur = ''
      let inQ = false
      for (let i = 0; i < line.length; i++) {
        const ch = line[i]
        if (ch === '"') {
          if (inQ && line[i + 1] === '"') {
            cur += '"'
            i++
          } else {
            inQ = !inQ
          }
        } else if (ch === ',' && !inQ) {
          out.push(cur.trim())
          cur = ''
        } else {
          cur += ch
        }
      }
      out.push(cur.trim())
      return out
    }
    const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase())
    const colIdx = (names: string[]) => headers.findIndex((h) => names.some((n) => h.includes(n)))
    const qI = colIdx(['question', 'stem', 'text'])
    const aI = colIdx(['option a', 'opt_a', 'opt a', 'a'])
    const bI = colIdx(['option b', 'opt_b', 'opt b', 'b'])
    const cI = colIdx(['option c', 'opt_c', 'opt c', 'c'])
    const dI = colIdx(['option d', 'opt_d', 'opt d', 'd'])
    const ansI = colIdx(['answer', 'correct', 'ans', 'key'])
    const expI = colIdx(['explanation', 'solution', 'sol'])
    const secI = colIdx(['section', 'subject'])
    const topicI = colIdx(['topic', 'chapter'])

    const qs: Question[] = []
    for (let r = 1; r < lines.length; r++) {
      const cols = parseCsvLine(lines[r])
      const text = cols[qI >= 0 ? qI : 0]
      if (!text) continue
      const options: QuestionOption[] = [
        { key: 'A', text: cols[aI >= 0 ? aI : 1] || 'A' },
        { key: 'B', text: cols[bI >= 0 ? bI : 2] || 'B' },
        { key: 'C', text: cols[cI >= 0 ? cI : 3] || 'C' },
        { key: 'D', text: cols[dI >= 0 ? dI : 4] || 'D' },
      ]
      const ansRaw = (ansI >= 0 ? cols[ansI] : '').trim().toUpperCase()
      const correctAnswer: OptionKey | null = ['A', 'B', 'C', 'D'].includes(ansRaw)
        ? (ansRaw as OptionKey)
        : ['1', '2', '3', '4'].includes(ansRaw)
          ? OPTION_KEYS[parseInt(ansRaw, 10) - 1]
          : null
      qs.push({
        id: `csv-q${r}`,
        number: r,
        text,
        options,
        correctAnswer,
        explanation: expI >= 0 ? cols[expI] || undefined : undefined,
        section:
          (secI >= 0 && cols[secI]) ||
          classifyQuestionSection(text, options.map((o) => o.text).join(' '), examId, r - 1, lines.length - 1),
        topic: topicI >= 0 ? cols[topicI] || undefined : undefined,
        answerSource: correctAnswer ? 'answer-key' : undefined,
      })
    }
    return qs
  }

  return parseQuestionsFromText(content, examId, fileName.replace(/\.[^.]+$/, ''))
}
