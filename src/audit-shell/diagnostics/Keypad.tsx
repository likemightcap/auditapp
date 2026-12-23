import { Icon } from '../Icon'
import { keys, type KeypadKey } from './keypadInput'

export function Keypad({ label, onKey }: { label: string; onKey: (key: KeypadKey) => void }) {
  return <div className="audit-keypad" role="group" aria-label={`Number pad for ${label}`}>
    {keys.map(key => <button key={key} type="button" data-key={key} aria-label={key === 'back' ? 'Delete last digit' : key === '.' ? 'Decimal point' : undefined}
      onPointerDown={event => event.preventDefault()} onClick={() => onKey(key)}>{key === 'back' ? <Icon name="backspace" /> : key}</button>)}
  </div>
}
