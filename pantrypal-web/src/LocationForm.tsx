import { useState } from 'react';
import { Location, StorageTemperature, TEMPERATURE_TYPES, TEMPERATURE_LABELS, LOCATION_ICONS } from './types';

interface Props {
  initial?: Location;
  onCancel: () => void;
  onSave: (name: string, icon: string | null, temp: StorageTemperature | null) => Promise<void>;
}

export default function LocationForm({ initial, onCancel, onSave }: Props) {
  const [name, setName] = useState(initial?.name ?? '');
  const [icon, setIcon] = useState<string | null>(initial?.icon ?? LOCATION_ICONS[0]);
  const [temp, setTemp] = useState<StorageTemperature | null>(initial?.temperature_type ?? null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setErr('Please enter a name.');
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await onSave(name.trim(), icon, temp);
    } catch (e: any) {
      setErr(e.message ?? String(e));
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>{initial ? 'Edit location' : 'New location'}</h2>
        <form onSubmit={submit}>
          <label>
            Name
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Basement freezer"
            />
          </label>

          <label>Icon</label>
          <div className="icon-grid">
            {LOCATION_ICONS.map((ic) => (
              <button
                type="button"
                key={ic}
                className={`icon-opt ${icon === ic ? 'sel' : ''}`}
                onClick={() => setIcon(ic)}
              >
                {ic}
              </button>
            ))}
          </div>

          <label>Storage temperature</label>
          <div className="chip-row">
            {TEMPERATURE_TYPES.map((t) => (
              <button
                type="button"
                key={t}
                className={`chip ${temp === t ? 'sel' : ''}`}
                onClick={() => setTemp(temp === t ? null : t)}
              >
                {TEMPERATURE_LABELS[t]}
              </button>
            ))}
          </div>

          {err && <div className="alert error">{err}</div>}

          <div className="modal-actions">
            <button type="button" className="btn ghost" onClick={onCancel}>
              Cancel
            </button>
            <button type="submit" className="btn primary" disabled={busy}>
              {busy ? 'Saving…' : initial ? 'Save' : 'Add location'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
