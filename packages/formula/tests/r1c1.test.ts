import { describe, expect, it } from 'vitest'
import { fromR1C1, toR1C1 } from '../src/index.ts'

describe('R1C1', () => {
  const base = { row: 4, col: 2 } // C5

  it('writes relative refs as offsets and $ refs as 1-based numbers', () => {
    expect(toR1C1('=A1+$B$2+C5+Sheet2!D$7', base)).toBe('=R[-4]C[-2]+R2C2+RC+Sheet2!R7C[1]')
  })

  it('writes ranges, whole columns and whole rows', () => {
    expect(toR1C1('=SUM(A1:$C$3)+SUM(B:B)+SUM($2:3)', base)).toBe(
      '=SUM(R[-4]C[-2]:R3C3)+SUM(C[-1]:C[-1])+SUM(R2:R[-2])',
    )
  })

  it('reads R1C1 back to A1', () => {
    expect(fromR1C1('=R[-4]C[-2]+R2C2+RC+Sheet2!R7C[1]', base)).toBe('=A1+$B$2+C5+Sheet2!D$7')
    expect(fromR1C1('=SUM(C[-1]:C[-1])+SUM(R2:R[-2])', base)).toBe('=SUM(B:B)+SUM($2:3)')
  })

  it('leaves names and strings as they are', () => {
    expect(fromR1C1('=Tax+"RC"+RC[1]', base)).toBe('=Tax+"RC"+D5')
  })

  it('reads a lone row or column as a whole row or column, on a sheet too', () => {
    expect(fromR1C1("=SUM(R2)+SUM(C[1])+SUM(R)+SUM('My Sheet'!C3)", base)).toBe(
      "=SUM($2:$2)+SUM(D:D)+SUM(5:5)+SUM('My Sheet'!$C:$C)",
    )
    expect(fromR1C1('=Umsätze!R1C1+Größe', base)).toBe("='Umsätze'!$A$1+Größe")
  })

  it('gives #REF! for each end of a range outside the sheet', () => {
    expect(fromR1C1('=R[-9]C:RC+RC:RC[-3]+C[-3]+R[-5]+S!RC[-9]', base)).toBe(
      '=#REF!+#REF!+#REF!+#REF!+#REF!',
    )
  })

  it('gives #REF! for an offset outside the sheet', () => {
    expect(fromR1C1('=R[-9]C', base)).toBe('=#REF!')
  })
})
