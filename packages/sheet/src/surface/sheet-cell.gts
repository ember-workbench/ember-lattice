// The cell of a `LatticeSheet`: the formatted value, the cell style, conditional formats, the
// invalid marker, and the marks of other users (ADR 0017). A merge is a grid span; the grid draws
// notes. The grid also puts `aria-invalid` and the description on the gridcell, through the
// `cellInvalid` and `cellDescription` hooks of the surface columns.
import Component from '@glimmer/component'
import { cached } from '@glimmer/tracking'
import { htmlSafe } from '@ember/template'
import is from '@sindresorhus/is'
import type { CellStyle } from '@ember-lattice/formula'
import type { LatticeCellSignature } from '@ember-lattice/ember'
import type { ConditionalResult } from '../types.ts'
import { Later } from './later.ts'
import { SheetRowRef } from './refs.ts'

/**
 * Only plain color values go into the style attribute: a hex color, a color name, or a theme
 * token `var(--name)` with an optional hex or name fallback.
 */
const COLOR = /^(#[0-9a-f]{3,8}|[a-z]+|var\(--[a-z0-9-]+(,\s*(#[0-9a-f]{3,8}|[a-z]+))?\))$/i
const safeColor = (value: string | undefined) => (value && COLOR.test(value) ? value : undefined)

const ALIGN = new Set<string | undefined>(['left', 'center', 'right'])

/** Black or white, whichever has more contrast on the color. */
function textOn(color: string): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(color)?.[1]
  if (!hex) return '#fff'
  const lin = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  const l = 0.2126 * lin(0) + 0.7152 * lin(2) + 0.0722 * lin(4)
  return (l + 0.05) / 0.05 > 1.05 / (l + 0.05) ? '#000' : '#fff'
}

/** A declaration with a color, or nothing when the color is not a plain one. */
function colorRule(property: string, value: string | undefined): string[] {
  const color = safeColor(value)
  return color ? [`${property}: ${color}`] : []
}

function decoration(style: CellStyle): string[] {
  const lines = [style.underline && 'underline', style.strike && 'line-through'].filter(Boolean)
  return lines.length ? [`text-decoration: ${lines.join(' ')}`] : []
}

function conditionalCss(format: ConditionalResult | undefined): string[] {
  if (!format) return []
  return [
    ...css(format.style),
    ...colorRule('background-color', format.fill),
    ...barCss(format.bar),
  ]
}

function barCss(bar: ConditionalResult['bar']): string[] {
  const color = bar && safeColor(bar.color)
  if (!color) return []
  const pct = Math.round(bar.length * 100)
  return [`background-image: linear-gradient(to right, ${color} ${pct}%, transparent ${pct}%)`]
}

function css(style: CellStyle | undefined): string[] {
  if (!style) return []
  const out: string[] = []
  if (style.bold) out.push('font-weight: 700')
  if (style.italic) out.push('font-style: italic')
  out.push(...decoration(style))
  out.push(...colorRule('color', style.color), ...colorRule('background-color', style.fill))
  if (ALIGN.has(style.align)) out.push(`text-align: ${style.align}`)
  if (style.wrap) out.push('white-space: normal')
  return out
}

export default class SheetCell extends Component<LatticeCellSignature> {
  get ref(): SheetRowRef | undefined {
    const ref = this.args.row.original
    return ref instanceof SheetRowRef ? ref : undefined
  }

  get surface() {
    return this.ref?.surface
  }

  get book() {
    return this.surface?.workbook
  }

  get row() {
    return this.args.row.id
  }

  get col() {
    return this.args.column.id
  }

  get data() {
    return this.surface?.sheet.cell(this.row, this.col)
  }

  get text() {
    const s = this.surface
    if (!s) return ''
    // While the user types in the formula bar, the cell shows that text.
    const draft = s.entry?.draftAt(this.row, this.col)
    return draft ?? s.workbook.display(s.sheetId, this.row, this.col).text
  }

  @cached get conditional(): Later<ConditionalResult> | undefined {
    const s = this.surface
    if (!s || !s.sheet.rules.some(r => s.contains(r.range, this.row, this.col))) return undefined
    // The read makes the cache depend on the value.
    void this.data?.computed
    return new Later(s.workbook.conditionalFormat(s.sheetId, this.row, this.col))
  }

  get invalid() {
    return this.surface?.cellInvalid(this.row, this.col) ?? false
  }

  get peers() {
    return this.surface?.peersAt(this.row, this.col)
  }

  /** The mark of a ref in the open formula. */
  get mark() {
    return this.surface?.entry?.markAt(this.row, this.col)
  }

  get peerLabelStyle() {
    const color = safeColor(this.peers?.cursor?.color)
    return color ? htmlSafe(`background-color: ${color}; color: ${textOn(color)}`) : undefined
  }

  get style() {
    const data = this.data
    const rules: string[] = []
    if (is.number(data?.computed)) rules.push('text-align: end')
    rules.push(...css(data?.style ? this.book?.styles.get(data.style) : undefined))
    const s = this.surface
    const formatted = s ? s.workbook.display(s.sheetId, this.row, this.col).color : undefined
    rules.push(...colorRule('color', formatted), ...conditionalCss(this.conditional?.value))
    const peers = this.peers
    rules.push(...colorRule('--lt-sheet-peer', peers?.cursor?.color ?? peers?.selection?.color))
    return htmlSafe(rules.join('; '))
  }

  get hasConditional() {
    const cf = this.conditional?.value
    return !!cf && (!!cf.style || !!cf.fill || !!cf.bar)
  }

  <template>
    <span
      class='lt-sheet-cell'
      style={{this.style}}
      data-cf={{if this.hasConditional 'true'}}
      data-invalid={{if this.invalid 'true'}}
      data-peer-cursor={{if this.peers.cursor 'true'}}
      data-peer-selection={{if this.peers.selection 'true'}}
      data-locked={{if this.peers.lock 'true'}}
      data-ref={{this.mark.color}}
      data-ref-edges={{this.mark.edges}}
      data-ref-pending={{if this.mark.pending 'true'}}
    >
      {{this.text}}
      {{#if this.peers.cursor}}
        <span class='lt-sheet-peer-label' aria-hidden='true' style={{this.peerLabelStyle}}>
          {{this.peers.cursor.name}}
        </span>
      {{/if}}
    </span>
  </template>
}
