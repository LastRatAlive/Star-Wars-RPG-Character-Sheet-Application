import type { SkillInfo, Weapon } from './rules/character'
import { byName } from './rules/order'

export const BLANK_WEAPON: Weapon = { name: '', skill: 'RANGLT', damage: 0, addBrawn: false, crit: 3, range: 'Medium', qualities: '', encumbrance: 1 }
const num = (v: string) => (v === '' ? null : +v)

export function WeaponForm({ value: w, skills, onChange, onSave, onCancel }: { value: Weapon; skills: Record<string, SkillInfo>; onChange: (w: Weapon) => void; onSave: () => void; onCancel: () => void }) {
  return (
    <div className="form">
      <label>Name <input value={w.name} onChange={(e) => onChange({ ...w, name: e.target.value })} /></label>
      <label>Skill <select value={w.skill} onChange={(e) => onChange({ ...w, skill: e.target.value, addBrawn: ['MELEE', 'BRAWL'].includes(e.target.value) })}>
        <option value="">Not set</option>{byName(skills).filter(([k, s]) => s.group === 'Combat' || k === w.skill).map(([k, s]) => <option key={k} value={k}>{s.name}</option>)}</select></label>
      <label>Damage <input type="number" value={w.damage ?? ''} onChange={(e) => onChange({ ...w, damage: num(e.target.value) })} /></label>
      <label><input type="checkbox" checked={w.addBrawn} onChange={(e) => onChange({ ...w, addBrawn: e.target.checked })} /> Add Brawn</label>
      <label>Crit <input type="number" value={w.crit ?? ''} onChange={(e) => onChange({ ...w, crit: num(e.target.value) })} /></label>
      <label>Range <select value={w.range} onChange={(e) => onChange({ ...w, range: e.target.value })}><option value="">Not set</option>{['Engaged', 'Short', 'Medium', 'Long', 'Extreme'].map((r) => <option key={r}>{r}</option>)}</select></label>
      <label>Encumbrance <input type="number" value={w.encumbrance} onChange={(e) => onChange({ ...w, encumbrance: +e.target.value })} /></label>
      <label className="full">Qualities <input value={w.qualities} onChange={(e) => onChange({ ...w, qualities: e.target.value })} /></label>
      <span className="row"><button type="button" className="primary" disabled={!w.name.trim()} onClick={onSave}>Save weapon</button><button type="button" onClick={onCancel}>Cancel</button></span>
    </div>
  )
}
