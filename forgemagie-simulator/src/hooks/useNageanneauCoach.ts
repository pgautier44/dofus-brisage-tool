import { useCallback, useEffect, useMemo, useState } from 'react';
import { getNageanneauAdvice } from '../nageanneau/coach';
import { NAGEANNEAU_FRESH_VALUES, RUNE_BY_ID } from '../nageanneau/config';
import { observePose } from '../nageanneau/observe';
import {
  closeWorkshop,
  loadCounters,
  loadExoPassRate,
  loadJournal,
  loadState,
  loadTargets,
  saveCounters,
  saveExoPassRate,
  saveJournal,
  saveState,
  saveTargets,
} from '../nageanneau/storage';
import type { JournalEntry, LineId, LineValues, ObjectState, RecalCounters, TargetOverrides } from '../nageanneau/types';

let journalIdCounter = 0;
function nextId(): string {
  journalIdCounter += 1;
  return `nage_${Date.now()}_${journalIdCounter}`;
}

export function useNageanneauCoach() {
  const [state, setState] = useState<ObjectState>(() => loadState());
  const [counters, setCounters] = useState<RecalCounters>(() => loadCounters());
  const [targets, setTargets] = useState<TargetOverrides>(() => loadTargets());
  const [journal, setJournal] = useState<JournalEntry[]>(() => loadJournal());
  const [exoPassRate, setExoPassRateState] = useState<number>(() => loadExoPassRate());
  const [undoStack, setUndoStack] = useState<{ state: ObjectState; counters: RecalCounters }[]>([]);

  useEffect(() => saveState(state), [state]);
  useEffect(() => saveCounters(counters), [counters]);
  useEffect(() => saveTargets(targets), [targets]);
  useEffect(() => saveJournal(journal), [journal]);
  useEffect(() => saveExoPassRate(exoPassRate), [exoPassRate]);

  const advice = useMemo(() => getNageanneauAdvice(state, counters, targets, exoPassRate), [state, counters, targets, exoPassRate]);

  const setTarget = useCallback((lineId: LineId, value: number | null) => {
    setTargets((t) => ({ ...t, [lineId]: value }));
  }, []);

  const resetTargets = useCallback(() => setTargets({}), []);

  const setExoPassRate = useCallback((rate: number) => setExoPassRateState(rate), []);

  /** Enregistre une pose réellement observée (rune recommandée ou choisie manuellement) :
   *  compare l'état avant/après, met à jour puits + compteurs + journal (règle "Après
   *  chaque rune"). */
  const recordPose = useCallback(
    (runeId: string, valuesAfter: LineValues) => {
      const rune = RUNE_BY_ID[runeId];
      if (!rune) return;
      setUndoStack((stack) => [...stack, { state, counters }]);
      const result = observePose(rune, state, valuesAfter, counters);
      setState(result.nextState);
      setCounters(result.nextCounters);
      setJournal((j) =>
        [
          {
            id: nextId(),
            rune: rune.label,
            outcome: result.outcome,
            lostLines: result.lostLines,
            puitsBefore: state.puits,
            puitsAfter: result.nextState.puits,
          },
          ...j,
        ].slice(0, 300)
      );
    },
    [state, counters]
  );

  const setValue = useCallback((lineId: LineId, value: number) => {
    setState((s) => ({ ...s, values: { ...s.values, [lineId]: value } }));
  }, []);

  const setPuits = useCallback((value: number) => {
    setState((s) => ({ ...s, puits: value }));
  }, []);

  const undo = useCallback(() => {
    setUndoStack((stack) => {
      if (stack.length === 0) return stack;
      const prev = stack[stack.length - 1];
      setState(prev.state);
      setCounters(prev.counters);
      setJournal((j) => j.slice(1));
      return stack.slice(0, -1);
    });
  }, []);

  const closeSession = useCallback(() => {
    setState((s) => closeWorkshop(s));
  }, []);

  const resetToFresh = useCallback(() => {
    setState({ values: { ...NAGEANNEAU_FRESH_VALUES }, puits: 0 });
    setJournal([]);
    setUndoStack([]);
  }, []);

  return {
    state,
    advice,
    targets,
    journal,
    exoPassRate,
    canUndo: undoStack.length > 0,
    setTarget,
    resetTargets,
    setExoPassRate,
    recordPose,
    setValue,
    setPuits,
    undo,
    closeSession,
    resetToFresh,
  };
}
