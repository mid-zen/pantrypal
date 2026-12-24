import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';
import { Household, Location, Item, StorageTemperature } from './types';

interface DataState {
  loading: boolean;
  error: string | null;
  household: Household | null;
  locations: Location[];
  items: Item[];
}

export function useData(userId: string | undefined) {
  const [state, setState] = useState<DataState>({
    loading: true,
    error: null,
    household: null,
    locations: [],
    items: [],
  });

  const loadAll = useCallback(async () => {
    if (!userId) return;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      // Find (or create) the user's household.
      const { data: memberships, error: mErr } = await supabase
        .from('household_members')
        .select('household_id')
        .eq('user_id', userId);
      if (mErr) throw mErr;

      let householdId = memberships?.[0]?.household_id as string | undefined;

      if (!householdId) {
        const { data: created, error: cErr } = await supabase.rpc('create_household', {
          household_name: 'My Home',
        });
        if (cErr) throw cErr;
        householdId = (created as Household).id;
      }

      const [{ data: hh }, { data: locs, error: lErr }, { data: its, error: iErr }] =
        await Promise.all([
          supabase.from('households').select('*').eq('id', householdId).single(),
          supabase
            .from('inventory_locations')
            .select('*')
            .eq('household_id', householdId)
            .order('created_at'),
          supabase
            .from('inventory_items')
            .select('*')
            .eq('household_id', householdId)
            .order('created_at', { ascending: false }),
        ]);
      if (lErr) throw lErr;
      if (iErr) throw iErr;

      setState({
        loading: false,
        error: null,
        household: (hh as Household) ?? null,
        locations: (locs as Location[]) ?? [],
        items: (its as Item[]) ?? [],
      });
    } catch (e: any) {
      setState((s) => ({ ...s, loading: false, error: e.message ?? String(e) }));
    }
  }, [userId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const householdId = state.household?.id;

  const addItem = useCallback(
    async (input: Partial<Item>) => {
      if (!householdId) return;
      const { error } = await supabase.from('inventory_items').insert({
        household_id: householdId,
        location_id: input.location_id ?? null,
        name: input.name,
        quantity: input.quantity ?? 1,
        unit: input.unit ?? null,
        category: input.category ?? null,
        best_before: input.best_before ?? null,
        expiry_date: input.expiry_date ?? null,
        notes: input.notes ?? null,
      });
      if (error) throw error;
      await loadAll();
    },
    [householdId, loadAll]
  );

  const updateItem = useCallback(
    async (id: string, patch: Partial<Item>) => {
      const { error } = await supabase
        .from('inventory_items')
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq('id', id);
      if (error) throw error;
      await loadAll();
    },
    [loadAll]
  );

  const deleteItem = useCallback(
    async (id: string) => {
      const { error } = await supabase.from('inventory_items').delete().eq('id', id);
      if (error) throw error;
      await loadAll();
    },
    [loadAll]
  );

  const addLocation = useCallback(
    async (name: string, icon: string | null, temp: StorageTemperature | null) => {
      if (!householdId) return;
      const { error } = await supabase.from('inventory_locations').insert({
        household_id: householdId,
        name,
        icon,
        temperature_type: temp,
      });
      if (error) throw error;
      await loadAll();
    },
    [householdId, loadAll]
  );

  const updateLocation = useCallback(
    async (id: string, name: string, icon: string | null, temp: StorageTemperature | null) => {
      const { error } = await supabase
        .from('inventory_locations')
        .update({ name, icon, temperature_type: temp })
        .eq('id', id);
      if (error) throw error;
      await loadAll();
    },
    [loadAll]
  );

  const deleteLocation = useCallback(
    async (id: string) => {
      const { error } = await supabase.from('inventory_locations').delete().eq('id', id);
      if (error) throw error;
      await loadAll();
    },
    [loadAll]
  );

  return {
    ...state,
    reload: loadAll,
    addItem,
    updateItem,
    deleteItem,
    addLocation,
    updateLocation,
    deleteLocation,
  };
}
