/**
 * The drawing behind the home page's headline: a tilted city grid with a route through three stops.
 * Made up, not a real place, and decorative, so it's hidden from screen readers. Plain SVG on the
 * server: no map library or tiles, so the page's first screen doesn't wait for them.
 */

/** A city block, in grid units. */
const BLOCK = { w: 28, h: 24 }
/** Tilts the grid. `corner` applies the same transform by hand, to keep route lines and stops unskewed. */
const TILT = { a: 0.85, b: -0.53, c: 0.83, d: 0.54, x: 690, y: 16 }

type Corner = readonly [street: number, avenue: number]

/** A street corner, in the drawing's coordinates. */
function corner([street, avenue]: Corner): [number, number] {
  const gx = street * BLOCK.w
  const gy = avenue * BLOCK.h
  const round = (n: number) => Math.round(n * 10) / 10
  return [round(TILT.a * gx + TILT.c * gy + TILT.x), round(TILT.b * gx + TILT.d * gy + TILT.y)]
}

/** From stop to stop, turning only at corners so the route follows the streets. */
const LEGS: Corner[][] = [
  // prettier-ignore
  [[-16, 18], [-12, 18], [-12, 21], [-7, 21], [-7, 24], [-4, 24], [-4, 22]],
  // prettier-ignore
  [[-4, 22], [0, 22], [0, 25], [5, 25], [5, 20], [8, 20]],
]
const STOPS = [LEGS[0][0], LEGS[1][0], LEGS[1][LEGS[1].length - 1]]

const line = (corners: Corner[]) => corners.map((c) => corner(c).join(",")).join(" ")

/** Blocks filled a little darker, repeating every 5 × 5, so the grid isn't uniform. */
// prettier-ignore
const SHADED: Corner[] = [[0, 1], [3, 0], [2, 3], [4, 4], [1, 4]]

export function HeroMap({ className }: { className?: string }) {
  const district = { w: BLOCK.w * 5, h: BLOCK.h * 5 }
  return (
    <svg viewBox="0 0 1440 630" preserveAspectRatio="xMaxYMid slice" aria-hidden className={className}>
      <defs>
        <pattern id="hero-blocks" width={district.w} height={district.h} patternUnits="userSpaceOnUse">
          {Array.from({ length: 25 }, (_, i) => {
            const [col, row] = [i % 5, Math.floor(i / 5)]
            const shaded = SHADED.some(([c, r]) => c === col && r === row)
            return (
              <rect
                key={i}
                x={col * BLOCK.w + 3}
                y={row * BLOCK.h + 3}
                width={BLOCK.w - 6}
                height={BLOCK.h - 6}
                className={shaded ? "fill-foreground/[0.08]" : "fill-foreground/[0.04]"}
              />
            )
          })}
          {/* A wider avenue around every district. */}
          <path
            d={`M0 0H${district.w}M0 0V${district.h}`}
            fill="none"
            strokeWidth="3"
            className="stroke-foreground/15"
          />
        </pattern>
      </defs>

      <g transform={`matrix(${TILT.a} ${TILT.b} ${TILT.c} ${TILT.d} ${TILT.x} ${TILT.y})`}>
        <rect x="-1400" y="-1200" width="2800" height="2800" fill="url(#hero-blocks)" />
      </g>

      <g fill="none" strokeLinejoin="round" strokeLinecap="round">
        <polyline points={line(LEGS[0])} strokeWidth="3" className="stroke-map" />
        <polyline points={line(LEGS[1])} strokeWidth="3" strokeDasharray="3 9" className="stroke-map" />
        <polyline
          points={line([...LEGS[0], ...LEGS[1].slice(1)])}
          pathLength={100}
          strokeWidth="4"
          strokeDasharray="6 94"
          className="hidden animate-[route-glint_9s_linear_infinite] stroke-foreground/70 motion-safe:block"
        />
      </g>

      {STOPS.map((stop, i) => {
        const [x, y] = corner(stop)
        return (
          <g key={i} transform={`translate(${x} ${y})`}>
            <circle r="26" className="fill-map/15" />
            <circle r="13" strokeWidth="1.5" className="fill-background stroke-map" />
            <circle r="5" className="fill-map" />
            <text x="-20" y="-18" textAnchor="end" className="fill-foreground/70 font-mono text-[13px] tracking-widest">
              {`0${i + 1}`}
            </text>
          </g>
        )
      })}
    </svg>
  )
}
