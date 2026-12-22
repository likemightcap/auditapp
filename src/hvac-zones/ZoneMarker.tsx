import { zoneStyle } from '../domain/hvac/zones'
import type { MapEntity } from '../types'

export function ZoneMarker({ marker, number, zoom }: { marker: MapEntity; number: number; zoom: number }) {
  const { color, dashed } = zoneStyle(number)
  const halfW = (marker.width * zoom) / 2 + 2
  const halfH = (marker.height * zoom) / 2 + 2
  return (
    <g
      className="hz-marker"
      data-zone={number}
      pointerEvents="none"
      transform={`translate(${marker.x} ${marker.y}) scale(${1 / zoom})`}
    >
      <rect
        x={-halfW}
        y={-halfH}
        width={2 * halfW}
        height={2 * halfH}
        rx={5}
        fill="none"
        stroke="#fff"
        strokeWidth={4}
      />
      <rect
        x={-halfW}
        y={-halfH}
        width={2 * halfW}
        height={2 * halfH}
        rx={5}
        fill="none"
        stroke={color}
        strokeWidth={2.5}
        strokeDasharray={dashed ? '5 3' : undefined}
      />
      <g transform={`translate(${halfW} ${-halfH})`}>
        <circle r={number > 9 ? 10 : 8} fill={color} stroke="#fff" strokeWidth={1.5} />
        <text
          textAnchor="middle"
          dominantBaseline="central"
          className="hz-badge-text"
          fill="#fff"
          fontSize={10.4}
          fontWeight={800}
          fontFamily="system-ui, sans-serif"
        >
          {number}
        </text>
      </g>
    </g>
  )
}
