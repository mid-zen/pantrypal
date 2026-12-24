import { useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { useData } from './useData';
import Auth from './Auth';
import ItemForm, { ItemDraft } from './ItemForm';
import LocationForm from './LocationForm';
import { Item, Location, TEMPERATURE_LABELS } from './types';
import { expiryLevel, levelColor, expiryText, effectiveDate, daysUntil } from './expiry';
import {
  notificationPermission,
  requestNotificationPermission,
  maybeNotifyExpiring,
} from './notify';

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  if (!ready) return <div className="splash">Loading…</div>;
  if (!session) return <Auth />;
  return <Dashboard session={session} />;
}

function Dashboard({ session }: { session: Session }) {
  const data = useData(session.user.id);
  const { loading, error, locations, items } = data;

  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState<null | { locationId: string | null }>(null);
  const [editingItem, setEditingItem] = useState<Item | null>(null);
  const [addingLocation, setAddingLocation] = useState(false);
  const [editingLocation, setEditingLocation] = useState<Location | null>(null);
  const [notifPerm, setNotifPerm] = useState(notificationPermission());

  useEffect(() => {
    if (!loading) maybeNotifyExpiring(items);
  }, [loading, items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? items.filter((i) => i.name.toLowerCase().includes(q)) : items;
  }, [items, search]);

  const attention = useMemo(
    () =>
      [...items]
        .filter((i) => {
          const d = daysUntil(effectiveDate(i));
          return d !== null && d <= 3;
        })
        .sort((a, b) => (daysUntil(effectiveDate(a))! - daysUntil(effectiveDate(b))!)),
    [items]
  );

  const itemsByLocation = (locId: string | null) =>
    filtered.filter((i) => i.location_id === locId);

  const saveNewItem = async (draft: ItemDraft) => {
    await data.addItem(draft);
    setAdding(null);
  };
  const saveEditItem = async (draft: ItemDraft) => {
    if (!editingItem) return;
    await data.updateItem(editingItem.id, draft);
    setEditingItem(null);
  };

  const enableNotifications = async () => {
    const p = await requestNotificationPermission();
    setNotifPerm(p);
    if (p === 'granted') maybeNotifyExpiring(items);
  };

  const unassigned = itemsByLocation(null);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">🥦</span>
          <strong>PantryPal</strong>
        </div>
        <div className="topbar-actions">
          {notifPerm !== 'granted' && notifPerm !== 'unsupported' && (
            <button className="btn ghost sm" onClick={enableNotifications} title="Enable reminders">
              🔔 Reminders
            </button>
          )}
          <button className="btn ghost sm" onClick={() => supabase.auth.signOut()}>
            Sign out
          </button>
        </div>
      </header>

      {error && <div className="alert error page">{error}</div>}

      {loading ? (
        <div className="splash">Loading your pantry…</div>
      ) : (
        <main className="content">
          {attention.length > 0 && (
            <section className="attention">
              <h2>⚠️ Needs attention</h2>
              <div className="attention-list">
                {attention.map((it) => (
                  <button key={it.id} className="attention-chip" onClick={() => setEditingItem(it)}>
                    <span className="dot" style={{ background: levelColor(expiryLevel(it)) }} />
                    {it.name}
                    <em>{expiryText(it)}</em>
                  </button>
                ))}
              </div>
            </section>
          )}

          <div className="toolbar">
            <input
              className="search"
              placeholder="Search items…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button className="btn ghost sm" onClick={() => setAddingLocation(true)}>
              + Location
            </button>
          </div>

          {locations.length === 0 && (
            <div className="empty">
              <p>No locations yet.</p>
              <button className="btn primary" onClick={() => setAddingLocation(true)}>
                Add your first location
              </button>
            </div>
          )}

          {locations.map((loc) => (
            <LocationSection
              key={loc.id}
              location={loc}
              items={itemsByLocation(loc.id)}
              onAddItem={() => setAdding({ locationId: loc.id })}
              onEditItem={setEditingItem}
              onDeleteItem={data.deleteItem}
              onEditLocation={() => setEditingLocation(loc)}
              onDeleteLocation={async () => {
                if (confirm(`Delete "${loc.name}"? Items in it become unassigned.`)) {
                  await data.deleteLocation(loc.id);
                }
              }}
            />
          ))}

          {unassigned.length > 0 && (
            <LocationSection
              location={null}
              items={unassigned}
              onAddItem={() => setAdding({ locationId: null })}
              onEditItem={setEditingItem}
              onDeleteItem={data.deleteItem}
            />
          )}
        </main>
      )}

      <button className="fab" onClick={() => setAdding({ locationId: locations[0]?.id ?? null })}>
        +
      </button>

      {adding && (
        <ItemForm
          locations={locations}
          defaultLocationId={adding.locationId}
          onCancel={() => setAdding(null)}
          onSave={saveNewItem}
        />
      )}
      {editingItem && (
        <ItemForm
          locations={locations}
          initial={editingItem}
          onCancel={() => setEditingItem(null)}
          onSave={saveEditItem}
        />
      )}
      {addingLocation && (
        <LocationForm
          onCancel={() => setAddingLocation(false)}
          onSave={async (name, icon, temp) => {
            await data.addLocation(name, icon, temp);
            setAddingLocation(false);
          }}
        />
      )}
      {editingLocation && (
        <LocationForm
          initial={editingLocation}
          onCancel={() => setEditingLocation(null)}
          onSave={async (name, icon, temp) => {
            await data.updateLocation(editingLocation.id, name, icon, temp);
            setEditingLocation(null);
          }}
        />
      )}
    </div>
  );
}

function LocationSection({
  location,
  items,
  onAddItem,
  onEditItem,
  onDeleteItem,
  onEditLocation,
  onDeleteLocation,
}: {
  location: Location | null;
  items: Item[];
  onAddItem: () => void;
  onEditItem: (i: Item) => void;
  onDeleteItem: (id: string) => Promise<void>;
  onEditLocation?: () => void;
  onDeleteLocation?: () => void;
}) {
  const [open, setOpen] = useState(true);
  const title = location ? location.name : 'Unassigned';
  const icon = location?.icon ?? '📦';
  const temp = location?.temperature_type;

  return (
    <section className="loc">
      <div className="loc-head">
        <button className="loc-toggle" onClick={() => setOpen(!open)}>
          <span className="loc-icon">{icon}</span>
          <span className="loc-name">{title}</span>
          {temp && <span className="temp-chip">{TEMPERATURE_LABELS[temp]}</span>}
          <span className="loc-count">{items.length}</span>
          <span className="caret">{open ? '▾' : '▸'}</span>
        </button>
        <div className="loc-actions">
          <button className="icon-btn" title="Add item here" onClick={onAddItem}>
            ＋
          </button>
          {onEditLocation && (
            <button className="icon-btn" title="Edit location" onClick={onEditLocation}>
              ✎
            </button>
          )}
          {onDeleteLocation && (
            <button className="icon-btn danger" title="Delete location" onClick={onDeleteLocation}>
              🗑
            </button>
          )}
        </div>
      </div>

      {open && (
        <div className="loc-body">
          {items.length === 0 ? (
            <p className="loc-empty">Nothing here yet.</p>
          ) : (
            items.map((it) => (
              <ItemRow key={it.id} item={it} onEdit={() => onEditItem(it)} onDelete={() => onDeleteItem(it.id)} />
            ))
          )}
        </div>
      )}
    </section>
  );
}

function ItemRow({ item, onEdit, onDelete }: { item: Item; onEdit: () => void; onDelete: () => void }) {
  const level = expiryLevel(item);
  const color = levelColor(level);
  const text = expiryText(item);
  return (
    <div className="item">
      <span className="item-dot" style={{ background: color }} />
      <div className="item-main" onClick={onEdit}>
        <div className="item-name">{item.name}</div>
        <div className="item-meta">
          {item.quantity > 1 || item.unit ? (
            <span>
              {item.quantity} {item.unit}
            </span>
          ) : null}
          {text && (
            <span className="item-expiry" style={{ color }}>
              {text}
            </span>
          )}
        </div>
      </div>
      <button
        className="icon-btn danger"
        title="Delete"
        onClick={() => {
          if (confirm(`Delete "${item.name}"?`)) onDelete();
        }}
      >
        ✕
      </button>
    </div>
  );
}
