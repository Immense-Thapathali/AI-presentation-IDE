import { useRef, useState, type PointerEvent, type ReactNode } from 'react'

type Point = { x: number; y: number }
export type Stroke = Point[]

const WIDTH = 1600
const HEIGHT = 900

function position(event: PointerEvent<Element>, element: Element): Point {
  const box = element.getBoundingClientRect()
  return {
    x: Math.min(
      WIDTH,
      Math.max(0, ((event.clientX - box.left) / box.width) * WIDTH),
    ),
    y: Math.min(
      HEIGHT,
      Math.max(0, ((event.clientY - box.top) / box.height) * HEIGHT),
    ),
  }
}

export function AnnotationStage({
  children,
  pen,
  laser,
  strokes,
  onDraw,
}: {
  children: ReactNode
  pen: boolean
  laser: boolean
  strokes: Stroke[]
  onDraw: (point: Point, start: boolean) => void
}) {
  const [beam, setBeam] = useState<Point | null>(null)
  const pointer = useRef<number | null>(null)

  function begin(event: PointerEvent<SVGSVGElement>) {
    if (!pen || event.button !== 0 || pointer.current !== null) return
    event.preventDefault()
    pointer.current = event.pointerId
    event.currentTarget.setPointerCapture(event.pointerId)
    onDraw(position(event, event.currentTarget), true)
  }

  function draw(event: PointerEvent<SVGSVGElement>) {
    if (pen && event.pointerId === pointer.current) {
      onDraw(position(event, event.currentTarget), false)
    }
  }

  function end(event: PointerEvent<SVGSVGElement>) {
    if (pointer.current === event.pointerId) pointer.current = null
  }

  return (
    <div
      className="presenter-frame"
      onPointerMove={(event) => setBeam(position(event, event.currentTarget))}
      onPointerLeave={() => setBeam(null)}
    >
      {children}
      <svg
        aria-hidden="true"
        className={`presenter-ink${pen ? ' is-drawing' : ''}${laser ? ' is-laser' : ''}`}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        onPointerDown={begin}
        onPointerMove={draw}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
      >
        {strokes.map((stroke, index) =>
          stroke.length === 1 ? (
            <circle
              key={index}
              className="presenter-ink-dot"
              cx={stroke[0].x}
              cy={stroke[0].y}
              r="3.5"
            />
          ) : (
            <polyline
              key={index}
              className="presenter-ink-line"
              points={stroke.map(({ x, y }) => `${x},${y}`).join(' ')}
            />
          ),
        )}
        {laser && beam && (
          <circle className="presenter-laser" cx={beam.x} cy={beam.y} r="10" />
        )}
      </svg>
    </div>
  )
}
