import { NAGEANNEAU_FRESH_VALUES } from './config';
import { DEFAULT_EXO_PASS_RATE } from './model';
import { emptyRecalCounters, type JournalEntry, type ObjectState, type RecalCounters, type TargetOverrides } from './types';

const STATE_KEY = 'forgemagie:nageanneau:state:v1';
const COUNTERS_KEY = 'forgemagie:nageanneau:counters:v1';
const TARGETS_KEY = 'forgemagie:nageanneau:targets:v1';
const JOURNAL_KEY = 'forgemagie:nageanneau:journal:v1';
const EXO_RATE_KEY = 'forgemagie:nageanneau:exoRate:v1';

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore
  }
}

export function loadState(): ObjectState {
  return readJson<ObjectState>(STATE_KEY) ?? { values: { ...NAGEANNEAU_FRESH_VALUES }, puits: 0 };
}

export function saveState(state: ObjectState): void {
  writeJson(STATE_KEY, state);
}

export function loadCounters(): RecalCounters {
  return readJson<RecalCounters>(COUNTERS_KEY) ?? emptyRecalCounters();
}

export function saveCounters(counters: RecalCounters): void {
  writeJson(COUNTERS_KEY, counters);
}

export function loadTargets(): TargetOverrides {
  return readJson<TargetOverrides>(TARGETS_KEY) ?? {};
}

export function saveTargets(targets: TargetOverrides): void {
  writeJson(TARGETS_KEY, targets);
}

export function loadJournal(): JournalEntry[] {
  return readJson<JournalEntry[]>(JOURNAL_KEY) ?? [];
}

export function saveJournal(journal: JournalEntry[]): void {
  writeJson(JOURNAL_KEY, journal);
}

export function loadExoPassRate(): number {
  return readJson<number>(EXO_RATE_KEY) ?? DEFAULT_EXO_PASS_RATE;
}

export function saveExoPassRate(rate: number): void {
  writeJson(EXO_RATE_KEY, rate);
}

/** "Atelier fermé" (règle "Mémoire de session") : le puits est lié à la session de
 *  forgemagie, remis à 0 si on ferme l'atelier — sans toucher aux valeurs des lignes. */
export function closeWorkshop(state: ObjectState): ObjectState {
  return { ...state, puits: 0 };
}
