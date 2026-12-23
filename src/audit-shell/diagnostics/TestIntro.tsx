import type { ReactNode } from 'react'
import { illustration } from '../illustrations'

/** Recognizable equipment beside the readings already recorded. Values are shown as measured, without a verdict. */
export function TestIntro({ picture, readings, children }: {
  picture: 'test-safety' | 'test-combustion' | 'test-duct' | 'test-vent'
  readings?: readonly { label: string; value: string | null; unit?: string }[]; children: ReactNode
}) {
  return <div className="audit-test-intro"><img src={illustration(picture)} alt="" />
    <div>{children}
      {readings && <dl>{readings.map(item => <div key={item.label}><dt>{item.label}</dt>
        <dd>{item.value ?? '–'}{item.value !== null && item.unit && <small>{item.unit}</small>}</dd></div>)}</dl>}</div></div>
}
