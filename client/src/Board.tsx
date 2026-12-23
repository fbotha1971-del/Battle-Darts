import type { Dart, Mark } from '../../shared/game.ts'

export type PlacedDart = Dart & { at: { x: number; y: number } | null }

const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5]

// The treble and double rings are wider than on a real board, so that a thumb
// can hit them on a phone.
const R = { bull: 7, outerBull: 15, inner: 45, treble: 60, outer: 81, double: 97, rim: 119 }

const point = (r: number, deg: number) => {
  const a = ((deg - 90) * Math.PI) / 180
  return [r * Math.cos(a), r * Math.sin(a)] as const
}

function wedge(from: number, to: number, index: number) {
  const a = index * 18 - 9
  const b = a + 18
  const p = (r: number, deg: number) => point(r, deg).map((n) => n.toFixed(2)).join(' ')
  return `M${p(from, a)} L${p(to, a)} A${to} ${to} 0 0 1 ${p(to, b)} L${p(from, b)} A${from} ${from} 0 0 0 ${p(from, a)}Z`
}

const BANDS: { from: number; to: number; multiplier: 1 | 2 | 3; ring: boolean }[] = [
  { from: R.outerBull, to: R.inner, multiplier: 1, ring: false },
  { from: R.inner, to: R.treble, multiplier: 3, ring: true },
  { from: R.treble, to: R.outer, multiplier: 1, ring: false },
  { from: R.outer, to: R.double, multiplier: 2, ring: true },
]

export const MARK_LABEL: Record<Mark, string> = {
  own: 'yours',
  lost: 'yours, knocked out',
  closed: 'closed, nobody had it',
  taken: "an opponent's, knocked out",
}

export function MarkIcon({ mark }: { mark: Mark }) {
  const shape = {
    own: <path d="M0-4.2 4.2 0 0 4.2-4.2 0Z" />,
    lost: <path d="M-3.4-3.4 3.4 3.4M3.4-3.4-3.4 3.4" className="stroke" />,
    closed: <path d="M-3.8.2-1.2 3 3.8-2.8" className="stroke" />,
    taken: <path d="M0-4.8 1.4-1.6 4.8-1.4 2.1.8 3 4.2 0 2.3-3 4.2-2.1.8-4.8-1.4-1.4-1.6Z" />,
  }[mark]
  return <g className={`icon icon-${mark}`}>{shape}</g>
}

type Props = {
  marks: Record<number, Mark>
  /** What the marks mean, when the board isn't the viewer's own. */
  labels?: Record<Mark, string>
  darts?: PlacedDart[]
  onDart?: (dart: PlacedDart) => void
}

export function Board({ marks, labels = MARK_LABEL, darts = [], onDart }: Props) {
  const tap = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!onDart) return
    const target = (e.target as Element).closest<SVGElement>('[data-n]')
    if (!target) return
    const box = e.currentTarget.getBoundingClientRect()
    const scale = (2 * 120) / box.width
    onDart({
      number: Number(target.dataset.n),
      multiplier: Number(target.dataset.m) as 1 | 2 | 3,
      at: {
        x: (e.clientX - box.left) * scale - 120,
        y: (e.clientY - box.top) * scale - 120,
      },
    })
  }

  const summary = Object.entries(marks).map(([n, m]) => `${n} ${labels[m]}`)
  return (
    <svg
      className={onDart ? 'board live' : 'board'}
      viewBox="-120 -120 240 240"
      role="img"
      aria-label={`Dartboard. ${summary.join('. ') || 'Nothing marked yet'}.`}
      onClick={tap}
    >
      <defs>
        <pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="5" height="5" className="hatch-bg" />
          <rect width="1.8" height="5" className="hatch-line" />
        </pattern>
      </defs>
      <circle r={R.rim} className="rim" />
      {ORDER.map((n, i) => {
        const mark = marks[n]
        const [x, y] = point(107.5, i * 18)
        const [ix, iy] = point(70.5, i * 18)
        return (
          <g key={n} className={`${i % 2 ? 'odd' : 'even'} ${mark ? `mark-${mark}` : ''}`}>
            {BANDS.map((b) => (
              <path
                key={b.from}
                d={wedge(b.from, b.to, i)}
                className={b.ring ? 'ring' : 'bed'}
                data-n={n}
                data-m={b.multiplier}
              />
            ))}
            <text x={x} y={y} className="number">
              {n}
            </text>
            {mark && (
              <g transform={`translate(${ix.toFixed(2)} ${iy.toFixed(2)})`}>
                <MarkIcon mark={mark} />
              </g>
            )}
          </g>
        )
      })}
      <circle r={R.outerBull} className="bull-outer" data-n={25} data-m={1} />
      <circle r={R.bull} className="bull-inner" data-n={25} data-m={2} />
      {darts.map(
        (d, i) =>
          d.at && (
            <g key={i} className="dart" transform={`translate(${d.at.x} ${d.at.y})`}>
              <circle r="6" />
              <text>{i + 1}</text>
            </g>
          ),
      )}
    </svg>
  )
}

export function dartLabel(d: Dart) {
  if (d.number === 0) return 'Miss'
  if (d.number === 25) return d.multiplier === 2 ? 'Bull' : '25'
  return `${{ 1: '', 2: 'D', 3: 'T' }[d.multiplier]}${d.number}`
}

export function dartWords(d: Dart) {
  if (d.number === 0) return 'a miss'
  if (d.number === 25) return d.multiplier === 2 ? 'bull' : 'outer bull'
  return `${{ 1: 'single', 2: 'double', 3: 'treble' }[d.multiplier]} ${d.number}`
}
