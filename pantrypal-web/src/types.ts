export type StorageTemperature = 'frozen' | 'refrigerated' | 'cool' | 'room';

export interface Household {
  id: string;
  name: string;
  invite_code: string;
  created_at: string;
}

export interface Location {
  id: string;
  household_id: string;
  name: string;
  icon: string | null;
  temperature_type: StorageTemperature | null;
  temperature_c: number | null;
  created_at: string;
}

export interface Item {
  id: string;
  household_id: string;
  location_id: string | null;
  name: string;
  quantity: number;
  unit: string | null;
  category: string | null;
  date_added: string | null;
  best_before: string | null;
  expiry_date: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export const TEMPERATURE_LABELS: Record<StorageTemperature, string> = {
  frozen: 'Frozen',
  refrigerated: 'Fridge',
  cool: 'Cool',
  room: 'Room temp',
};

export const TEMPERATURE_TYPES: StorageTemperature[] = [
  'frozen',
  'refrigerated',
  'cool',
  'room',
];

// Emoji suggestions for locations (plain text, render everywhere).
export const LOCATION_ICONS = ['🧊', '❄️', '🗄️', '🚪', '🏠', '🧺', '🍶', '📦'];
