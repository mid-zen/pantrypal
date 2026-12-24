import { useState } from 'react';
import { Item, Location } from './types';

export interface ItemDraft {
  name: string;
  quantity: number;
  unit: string;
  location_id: string | null;
  expiry_date: string | null;
  notes: string;
}

interface Props {
  locations: Location[];
  defaultLocationId?: string | null;
  initial?: Item;
  onCancel: () => void;
  onSave: (draft: ItemDraft) => Promise<void>;
}

export default function ItemForm({ locations, defaultLocationId, initial, onCancel, onSave }: Props) {
  const [name, setName] = useState(initial?.name ?? '');
  const [quantity, setQuantity] = useState(String(initial?.quantity ?? 1));
  const [unit, setUnit] = useState(initial?.unit ?? '');
  const [locationId, setLocationId] = useState<string | null>(
    initial?.location_id ?? defaultLocationId ?? locations[0]?.id ?? null
  );
  const [expiry, setExpiry] = useState(initial?.expiry_date ?? initial?.best_before ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setErr('Please enter an item name.');
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await onSave({
        name: name.trim(),
        quantity: parseFloat(quantity) || 1,
        unit: unit.trim(),
        location_id: locationId,
        expiry_date: expiry || null,
        notes: notes.trim(),
      });
    } catch (e: any) {
      setErr(e.message ?? String(e));
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>{initial ? 'Edit item' : 'Add item'}</h2>
        <form onSubmit={submit}>
          <label>
            Name
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Whole milk"
            />
          </label>

          <div className="row">
            <label style={{ flex: 1 }}>
              Quantity
              <input
                type="number"
                min="0"
                step="any"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
              />
            </label>
            <label style={{ flex: 1.4 }}>
              Unit
              <input
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="pcs, L, kg…"
              />
            </label>
          </div>

          <label>
            Location
            <select value={locationId ?? ''} onChange={(e) => setLocationId(e.target.value || null)}>
              <option value="">Unassigned</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.icon ? `${l.icon} ` : ''}
                  {l.name}
                </option>
              ))}
            </select>
          </label>

          <label>
            Expiry date
            <input type="date" value={expiry ?? ''} onChange={(e) => setExpiry(e.target.value)} />
          </label>

          <label>
            Notes
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              placeholder="Optional"
            />
          </label>

          {err && <div className="alert error">{err}</div>}

          <div className="modal-actions">
            <button type="button" className="btn ghost" onClick={onCancel}>
              Cancel
            </button>
            <button type="submit" className="btn primary" disabled={busy}>
              {busy ? 'Saving…' : initial ? 'Save' : 'Add item'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
