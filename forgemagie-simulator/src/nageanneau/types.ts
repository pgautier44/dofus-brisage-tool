/**
 * Moteur générique pour un objet "suivi en direct" : contrairement à l'anneau PA
 * (src/engine/), ici on ne simule pas de tirage aléatoire — on lit l'état observé en
 * jeu après chaque pose (via l'OCR ou la saisie manuelle), on en déduit le puits par
 * une formule déterministe, et on recale une estimation heuristique de probabilité à
 * partir de ce qui a été réellement observé. Conçu pour le Nageanneau (exo PM) mais
 * réutilisable pour un autre objet suivi de la même façon (poser un nouveau config.ts
 * + items.ts suffit, aucun autre fichier de ce dossier n'a besoin d'être spécifique
 * au Nageanneau).
 */

export type LineId =
  | 'vit'
  | 'agi'
  | 'pui'
  | 'dair'
  | 'rpt'
  | 'rte'
  | 'rfe'
  | 'po'
  | 'pm'
  | 'cha'
  | 'sag'
  | 'deau'
  | 'tac';

/**
 * - 'useful' : ligne qu'on veut remonter vers sa cible (étape 3).
 * - 'junk' : ligne sacrifiable, sert de réserve pour absorber les pertes pendant la
 *   montée du puits (étape 1) — jamais une cible en soi.
 * - 'malus' : ligne à malus (Tacle) — jamais forgemagée, ni comme cible ni comme
 *   réserve, seulement suivie pour le calcul du poids total (puits).
 * - 'portee' : la Portée, un cas à part — toujours fixe à son max, protégée en
 *   urgence absolue si elle retombe à 0 (voir étape "Urgence").
 * - 'exo' : la ligne qu'on cherche à obtenir (le PM) — absente tant qu'elle n'est
 *   pas acquise (valeur 0 ou 1), jamais un jet normal.
 */
export type LineRole = 'useful' | 'junk' | 'malus' | 'portee' | 'exo';

export interface LineConfig {
  id: LineId;
  label: string;
  min: number;
  max: number;
  /** Poids de forgemagie par point (la "Densité" affichée en jeu au survol d'une rune). Peut être négatif pour une ligne à malus si le signe de la valeur elle-même ne suffit pas — ici inutile, le signe vient de la valeur (Tacle est négatif). */
  weightPerPoint: number;
  role: LineRole;
  /** Cible par défaut ; `null` = pas d'exigence (lignes sacrifiables/malus/exo tant qu'absent). Modifiable par l'utilisateur (TargetOverrides). */
  defaultTarget: number | null;
  /** 0 = inutile (réserve), 1 = secondaire, 2 = utile, 3 = critique. Sert de poids direct dans le score de l'étape 3. */
  importance: 0 | 1 | 2 | 3;
}

export interface RuneConfig {
  id: string;
  label: string;
  lineId: LineId;
  /** Gain apporté par la rune sur sa ligne (peut valoir 1 pour l'exo). */
  bonus: number;
  /** Poids de forgemagie de la rune (la "Densité" affichée en jeu). */
  weight: number;
  levelRequired: number;
}

export type LineValues = Record<LineId, number>;

export interface ObjectState {
  values: LineValues;
  puits: number;
}

export type TargetOverrides = Partial<Record<LineId, number | null>>;

export type RuneCategory = 'normal' | 'over' | 'exo';

export interface ProbabilityEstimate {
  category: RuneCategory;
  /** Avant recalage — utile pour debug/tests, jamais affiché tel quel. */
  modelCritique: number;
  modelNeutre: number;
  /** Après recalage bayésien par l'historique observé pour cette catégorie. */
  critique: number;
  neutre: number;
  echec: number;
}

/** Compteurs {tentatives, réussites} par catégorie, pour le recalage bayésien. */
export type RecalCounters = Record<RuneCategory, { attempts: number; successes: number }>;

export function emptyRecalCounters(): RecalCounters {
  return {
    normal: { attempts: 0, successes: 0 },
    over: { attempts: 0, successes: 0 },
    exo: { attempts: 0, successes: 0 },
  };
}

export type CoachStep = 'urgence' | 'puits' | 'exo' | 'useful' | 'done';

export interface RuneRecommendation {
  rune: RuneConfig;
  estimate: ProbabilityEstimate;
  /** % d'affichage : "passe sans perte" */
  passeSansPerte: number;
  /** % d'affichage : "passe, une ligne baisse" */
  passeAvecPerte: number;
  /** % d'affichage : "échec" */
  echec: number;
}

export interface CoachAdvice {
  step: CoachStep;
  puits: number;
  /** null seulement quand step === 'done' ou qu'aucune rune éligible n'existe. */
  recommendation: RuneRecommendation | null;
  alternatives: RuneRecommendation[];
  reason: string;
  /** Nombre moyen d'essais annoncé à l'étape "exo" (1 / probabilité de passer). */
  averageAttempts: number | null;
  warning: string | null;
}

export type Outcome = 'passee' | 'passee_avec_perte' | 'echec';

export interface JournalEntry {
  id: string;
  rune: string;
  outcome: Outcome;
  lostLines: LineId[];
  puitsBefore: number;
  puitsAfter: number;
}
