export function Bar({ value, max, invert = false }: { value: number; max: number; invert?: boolean }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0
  const health = invert ? 100 - pct : pct
  const tone = health > 66 ? 'ok' : health > 33 ? 'warn' : 'bad'
  return <div className="bar"><div className={`bar-fill ${tone}`} style={{ width: `${pct}%` }} /></div>
}
