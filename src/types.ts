export interface Attendant {
  id: string;
  name: string;
  phone: string;
  active: boolean;
}

export type PeriodPreset = 'today' | 'yesterday' | '7d' | '15d' | '30d' | 'custom';

export interface UnlistedAttendantStat {
  id: string;
  name: string;
  phone: string;
  count: number;
}

export interface PanelStats {
  period: PeriodPreset;
  from: string;
  to: string;
  totalRouted: number;
  byAttendant: Record<string, number>;
  lastRoutedAtByAttendant: Record<string, number>;
  unlistedAttendants: UnlistedAttendantStat[];
}

export interface PanelData {
  attendants: Attendant[];
  version: number;
  updatedAt: string;
  stats?: PanelStats;
  dbMissing?: boolean;
}
