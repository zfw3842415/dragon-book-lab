import type { FocusEventHandler } from 'react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'

type Option = string | { value: string; label: string }

interface ChoiceProps {
  id?: string
  label: string
  value: string
  options: readonly Option[]
  onChange: (value: string) => void
  disabled?: boolean
  onFocus?: FocusEventHandler<HTMLButtonElement>
  align?: 'start' | 'end'
}

export function Choice({ id, label, value, options, onChange, disabled, onFocus, align }: ChoiceProps) {
  const items = options.map(item => typeof item === 'string' ? { value: item, label: item } : item)
  const selected = items.find(item => item.value === value)
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger className="choice" id={id} aria-label={label} onFocus={onFocus}>
        <SelectValue placeholder="请选择">{selected?.label}</SelectValue>
      </SelectTrigger>
      <SelectContent align={align} aria-label={label}>
        {items.map(item => (
          <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

interface SpeedProps {
  label: string
  speed: number
  speeds: readonly number[]
  change: (speed: number) => void
}

export function SpeedChoice({ label, speed, speeds, change }: SpeedProps) {
  return (
    <Choice
      align="end"
      label={label}
      value={String(speed)}
      options={speeds.map(rate => ({ value: String(rate), label: rate + '×' }))}
      onChange={value => change(Number(value))}
    />
  )
}
