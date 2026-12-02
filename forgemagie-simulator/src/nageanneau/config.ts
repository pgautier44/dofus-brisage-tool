import type { LineConfig, LineId, LineValues, RuneConfig } from './types';

export const NAGEANNEAU_LABEL = 'Nageanneau (niveau 136)';

export const LINE_ORDER: LineId[] = ['vit', 'agi', 'pui', 'dair', 'rpt', 'rte', 'rfe', 'po', 'pm', 'cha', 'sag', 'deau', 'tac'];

export const LINES: Record<LineId, LineConfig> = {
  vit: { id: 'vit', label: 'Vitalité', min: 81, max: 120, weightPerPoint: 0.2, role: 'useful', defaultTarget: 120, importance: 2 },
  agi: { id: 'agi', label: 'Agilité', min: 21, max: 30, weightPerPoint: 1, role: 'useful', defaultTarget: 30, importance: 2 },
  pui: { id: 'pui', label: 'Puissance', min: 11, max: 15, weightPerPoint: 2, role: 'useful', defaultTarget: 15, importance: 2 },
  dair: { id: 'dair', label: 'Dommages Air', min: 5, max: 7, weightPerPoint: 5, role: 'useful', defaultTarget: 7, importance: 2 },
  rpt: { id: 'rpt', label: '% Résistance Terre', min: 5, max: 7, weightPerPoint: 6, role: 'useful', defaultTarget: 7, importance: 2 },
  rte: { id: 'rte', label: 'Résistance Terre (fixe)', min: 5, max: 7, weightPerPoint: 2, role: 'useful', defaultTarget: 5, importance: 1 },
  rfe: { id: 'rfe', label: 'Résistance Feu (fixe)', min: 5, max: 7, weightPerPoint: 2, role: 'useful', defaultTarget: 5, importance: 1 },
  po: { id: 'po', label: 'Portée', min: 1, max: 1, weightPerPoint: 51, role: 'portee', defaultTarget: 1, importance: 3 },
  pm: { id: 'pm', label: 'PM (exo)', min: 0, max: 0, weightPerPoint: 90, role: 'exo', defaultTarget: 1, importance: 3 },
  cha: { id: 'cha', label: 'Chance', min: 21, max: 30, weightPerPoint: 1, role: 'junk', defaultTarget: null, importance: 0 },
  sag: { id: 'sag', label: 'Sagesse', min: 31, max: 40, weightPerPoint: 3, role: 'junk', defaultTarget: null, importance: 0 },
  deau: { id: 'deau', label: 'Dommages Eau', min: 5, max: 7, weightPerPoint: 5, role: 'junk', defaultTarget: null, importance: 0 },
  tac: { id: 'tac', label: 'Tacle (malus)', min: -5, max: -4, weightPerPoint: 4, role: 'malus', defaultTarget: null, importance: 0 },
};

export const RUNES: RuneConfig[] = [
  { id: 'po', label: 'Po', lineId: 'po', bonus: 1, weight: 51, levelRequired: 90 },
  { id: 'gaPme', label: 'Ga Pme', lineId: 'pm', bonus: 1, weight: 90, levelRequired: 95 },

  { id: 'doAir', label: 'Do Air', lineId: 'dair', bonus: 1, weight: 5, levelRequired: 40 },
  { id: 'paDoAir', label: 'Pa Do Air', lineId: 'dair', bonus: 3, weight: 15, levelRequired: 45 },

  { id: 'doEau', label: 'Do Eau', lineId: 'deau', bonus: 1, weight: 5, levelRequired: 40 },
  { id: 'paDoEau', label: 'Pa Do Eau', lineId: 'deau', bonus: 3, weight: 15, levelRequired: 45 },

  { id: 'rePerTerre', label: 'Ré Per Terre', lineId: 'rpt', bonus: 1, weight: 6, levelRequired: 75 },

  { id: 'reTerre', label: 'Ré Terre', lineId: 'rte', bonus: 1, weight: 2, levelRequired: 30 },
  { id: 'paReTerre', label: 'Pa Ré Terre', lineId: 'rte', bonus: 3, weight: 6, levelRequired: 35 },
  { id: 'raReTerre', label: 'Ra Ré Terre', lineId: 'rte', bonus: 10, weight: 20, levelRequired: 40 },

  { id: 'reFeu', label: 'Ré Feu', lineId: 'rfe', bonus: 1, weight: 2, levelRequired: 30 },
  { id: 'paReFeu', label: 'Pa Ré Feu', lineId: 'rfe', bonus: 3, weight: 6, levelRequired: 35 },
  { id: 'raReFeu', label: 'Ra Ré Feu', lineId: 'rfe', bonus: 10, weight: 20, levelRequired: 40 },

  { id: 'tac', label: 'Tac', lineId: 'tac', bonus: 1, weight: 4, levelRequired: 55 },
  { id: 'paTac', label: 'Pa Tac', lineId: 'tac', bonus: 3, weight: 12, levelRequired: 60 },

  { id: 'sa', label: 'Sa', lineId: 'sag', bonus: 1, weight: 3, levelRequired: 15 },
  { id: 'paSa', label: 'Pa Sa', lineId: 'sag', bonus: 3, weight: 9, levelRequired: 20 },
  { id: 'raSa', label: 'Ra Sa', lineId: 'sag', bonus: 10, weight: 30, levelRequired: 25 },

  { id: 'pui', label: 'Pui', lineId: 'pui', bonus: 1, weight: 2, levelRequired: 15 },
  { id: 'paPui', label: 'Pa Pui', lineId: 'pui', bonus: 3, weight: 6, levelRequired: 20 },
  { id: 'raPui', label: 'Ra Pui', lineId: 'pui', bonus: 10, weight: 20, levelRequired: 25 },

  { id: 'age', label: 'Age', lineId: 'agi', bonus: 1, weight: 1, levelRequired: 1 },
  { id: 'paAge', label: 'Pa Age', lineId: 'agi', bonus: 3, weight: 3, levelRequired: 5 },
  { id: 'raAge', label: 'Ra Age', lineId: 'agi', bonus: 10, weight: 10, levelRequired: 10 },

  { id: 'cha', label: 'Cha', lineId: 'cha', bonus: 1, weight: 1, levelRequired: 1 },
  { id: 'paCha', label: 'Pa Cha', lineId: 'cha', bonus: 3, weight: 3, levelRequired: 5 },
  { id: 'raCha', label: 'Ra Cha', lineId: 'cha', bonus: 10, weight: 10, levelRequired: 10 },

  { id: 'vi', label: 'Vi', lineId: 'vit', bonus: 5, weight: 1, levelRequired: 1 },
  { id: 'paVi', label: 'Pa Vi', lineId: 'vit', bonus: 15, weight: 3, levelRequired: 5 },
  { id: 'raVi', label: 'Ra Vi', lineId: 'vit', bonus: 50, weight: 10, levelRequired: 10 },
];

export const RUNE_BY_ID: Record<string, RuneConfig> = Object.fromEntries(RUNES.map((r) => [r.id, r]));

/** Lignes jamais recommandées par le coach (malus) ni jamais utilisées comme réserve. */
export const JUNK_LINE_IDS: LineId[] = ['cha', 'sag', 'deau'];

/** Objet neuf (jet au hasard) — sert de valeurs de départ par défaut dans l'outil. */
export const NAGEANNEAU_FRESH_VALUES: LineValues = {
  vit: 100, agi: 25, pui: 13, dair: 6, rpt: 6, rte: 6, rfe: 6, po: 1, pm: 0, cha: 25, sag: 35, deau: 6, tac: -4,
};
