import { useEffect, useMemo, useState } from 'react';
import { LINE_ORDER, LINES, RUNES, RUNE_BY_ID } from '../nageanneau/config';
import { positiveWeight, totalWeight } from '../nageanneau/model';
import { effectiveTarget } from '../nageanneau/coach';
import type { CoachAdvice, CoachStep, LineId, LineValues, RuneRecommendation } from '../nageanneau/types';
import { useNageanneauCoach } from '../hooks/useNageanneauCoach';

const STEP_LABELS: Record<CoachStep, string> = {
  urgence: 'Urgence — Portée perdue',
  puits: 'Monter le puits',
  exo: 'Exo PM',
  useful: 'Remonter les lignes utiles',
  done: 'Terminé',
};

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function RecommendationCard({ rec, title }: { rec: RuneRecommendation; title?: string }) {
  return (
    <div className="nage-rune-card">
      {title && <div className="nage-rune-card-title">{title}</div>}
      <div className="nage-rune-name">
        {rec.rune.label} (+{rec.rune.bonus} {LINES[rec.rune.lineId].label}, poids {rec.rune.weight})
      </div>
      <div className="nage-rune-probas">
        <span className="nage-proba nage-proba-good">Passe sans perte : {pct(rec.passeSansPerte)}</span>
        <span className="nage-proba nage-proba-mid">Passe, une ligne baisse : {pct(rec.passeAvecPerte)}</span>
        <span className="nage-proba nage-proba-bad">Échec : {pct(rec.echec)}</span>
      </div>
    </div>
  );
}

function AdvicePanel({ advice }: { advice: CoachAdvice }) {
  return (
    <div className={`nage-advice-panel nage-step-${advice.step}`}>
      <div className="nage-step-badge">{STEP_LABELS[advice.step]}</div>
      <div className="nage-puits-line">
        Puits : {advice.puits.toFixed(1)} / {RUNE_BY_ID.gaPme.weight}
      </div>
      {advice.recommendation ? (
        <RecommendationCard rec={advice.recommendation} title="Rune à poser" />
      ) : (
        <div className="nage-no-rune">{advice.step === 'done' ? '🏆 Objectif atteint, arrête-toi.' : 'Aucune rune éligible à recommander.'}</div>
      )}
      {advice.averageAttempts !== null && (
        <p className="objectives-hint">
          Nombre moyen d'essais estimé avant de passer : <strong>{advice.averageAttempts.toFixed(0)}</strong> (1 / probabilité de
          passer).
        </p>
      )}
      <p className="nage-reason">{advice.reason}</p>
      {advice.alternatives.length > 0 && (
        <div className="nage-alternatives">
          <div className="nage-alternatives-title">Alternatives :</div>
          <div className="nage-alternatives-list">
            {advice.alternatives.map((alt) => (
              <RecommendationCard rec={alt} key={alt.rune.id} />
            ))}
          </div>
        </div>
      )}
      {advice.warning && <div className="nage-warning">⚠️ {advice.warning}</div>}
    </div>
  );
}

function LineGauge({ lineId, value, target }: { lineId: LineId; value: number; target: number | null }) {
  const line = LINES[lineId];
  const span = Math.max(1, line.max - line.min);
  const pctValue = Math.min(100, Math.max(0, ((value - line.min) / span) * 100));
  const ok = target === null || value >= target;
  return (
    <div className={`gauge ${ok ? 'gauge-ok' : 'gauge-warn'}`}>
      <div className="gauge-label">
        <span className="gauge-name">
          <span className="gauge-status-icon">{ok ? '✓' : '○'}</span> {line.label}
        </span>
        <span className="gauge-value">
          {value}
          {target !== null && <span className="gauge-target"> · objectif {target}</span>}
        </span>
      </div>
      <div className="gauge-track">
        <div className="gauge-fill" style={{ width: `${pctValue}%` }} />
      </div>
    </div>
  );
}

function ManualValuesPanel({
  values,
  onChange,
}: {
  values: LineValues;
  onChange: (lineId: LineId, value: number) => void;
}) {
  return (
    <details className="objectives-panel" open>
      <summary>Valeurs actuelles (saisie manuelle — pas d'OCR pour cet objet)</summary>
      <p className="objectives-hint">
        Mets à jour chaque ligne après une pose réelle en jeu, puis choisis la rune posée ci-dessous et clique "Enregistrer le
        résultat" : le puits et les probabilités sont recalculés à partir de la différence avant/après.
      </p>
      <div className="objectives-grid">
        {LINE_ORDER.map((id) => (
          <div className="objective-row" key={id}>
            <label>{LINES[id].label}</label>
            <input type="number" value={values[id]} onChange={(e) => onChange(id, Number(e.target.value))} />
          </div>
        ))}
      </div>
    </details>
  );
}

function ObjectivesPanel({
  targets,
  onChange,
  onReset,
}: {
  targets: Partial<Record<LineId, number | null>>;
  onChange: (lineId: LineId, value: number | null) => void;
  onReset: () => void;
}) {
  const editable = LINE_ORDER.filter((id) => LINES[id].role === 'useful');
  return (
    <details className="objectives-panel">
      <summary>Objectifs (cibles par ligne)</summary>
      <p className="objectives-hint">
        Laisse vide pour accepter la ligne sacrifiable sous son minimum naturel. Par défaut, les résistances visent leur
        plancher (5), pas leur maximum (7).
      </p>
      <div className="objectives-grid">
        {editable.map((id) => {
          const target = effectiveTarget(id, targets);
          return (
            <div className="objective-row" key={id}>
              <label>{LINES[id].label}</label>
              <input
                type="number"
                value={target ?? ''}
                placeholder="aucune"
                onChange={(e) => onChange(id, e.target.value === '' ? null : Number(e.target.value))}
              />
            </div>
          );
        })}
      </div>
      <button type="button" onClick={onReset}>
        Réinitialiser les objectifs par défaut
      </button>
    </details>
  );
}

export function NageanneauCoach() {
  const coach = useNageanneauCoach();
  const [draft, setDraft] = useState<LineValues>(coach.state.values);
  const [selectedRuneId, setSelectedRuneId] = useState<string>(coach.advice.recommendation?.rune.id ?? RUNES[0].id);

  const totalW = useMemo(() => totalWeight(coach.state.values), [coach.state.values]);
  const positiveW = useMemo(() => positiveWeight(coach.state.values), [coach.state.values]);

  // Resynchronise le brouillon quand l'état change depuis l'extérieur du formulaire
  // (annuler, réinitialiser, ou juste après un enregistrement) — le brouillon ne doit
  // jamais rester sur d'anciennes valeurs après une de ces actions.
  useEffect(() => {
    setDraft(coach.state.values);
  }, [coach.state.values]);

  // Même logique pour la rune présélectionnée : suit la recommandation courante tant
  // que l'utilisateur n'a pas encore enregistré de résultat pour cet état.
  useEffect(() => {
    if (coach.advice.recommendation) setSelectedRuneId(coach.advice.recommendation.rune.id);
  }, [coach.advice.recommendation?.rune.id]);

  function syncDraftToCurrent() {
    setDraft(coach.state.values);
  }

  function handleRecord() {
    coach.recordPose(selectedRuneId, draft);
  }

  return (
    <div className="nage-coach">
      <div className="nage-intro">
        <h3>Nageanneau — exo PM</h3>
        <p className="objectives-hint">
          Modèle différent de l'anneau PA : le puits est recalculé par la différence de poids total avant/après chaque pose
          que tu reportes ici (pas de simulation aléatoire), et les probabilités affichées sont des estimations qui se
          recalent sur ce que tu observes réellement en jeu — ce ne sont pas les vraies formules d'Ankama, qui ne sont pas
          publiées.
        </p>
      </div>

      <AdvicePanel advice={coach.advice} />

      <div className="gauges">
        <div className="gauges-header">
          <h3>État de l'objet</h3>
        </div>
        {LINE_ORDER.filter((id) => LINES[id].role !== 'malus').map((id) => (
          <LineGauge key={id} lineId={id} value={coach.state.values[id]} target={effectiveTarget(id, coach.targets)} />
        ))}
        <div className="gauge gauge-aux">
          <div className="gauge-label">
            <span>Poids total de l'objet (sert au calcul du puits, ne l'inclut pas lui-même)</span>
            <span className="gauge-value">{totalW.toFixed(1)}</span>
          </div>
        </div>
        <div className="gauge gauge-aux">
          <div className="gauge-label">
            <span>Poids positif (hors PM/Tacle)</span>
            <span className="gauge-value">{positiveW.toFixed(1)}</span>
          </div>
        </div>
      </div>

      <details className="objectives-panel nage-record-panel" open>
        <summary>Enregistrer une pose réelle</summary>
        <p className="objectives-hint">
          Pose la rune en jeu, note ce que tu vois à l'écran, choisis la rune posée et mets à jour les valeurs ci-dessous à
          leur nouvel état avant de cliquer "Enregistrer le résultat".
        </p>
        <div className="objective-row">
          <label>Rune posée</label>
          <select value={selectedRuneId} onChange={(e) => setSelectedRuneId(e.target.value)}>
            {RUNES.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label} (+{r.bonus} {LINES[r.lineId].label}, poids {r.weight})
              </option>
            ))}
          </select>
        </div>
        <ManualValuesPanel values={draft} onChange={(id, v) => setDraft((d) => ({ ...d, [id]: v }))} />
        <div className="nage-record-actions">
          <button type="button" onClick={syncDraftToCurrent}>
            Resynchroniser avec l'état actuel
          </button>
          <button type="button" className="coach-apply-btn" onClick={handleRecord}>
            Enregistrer le résultat
          </button>
        </div>
      </details>

      <ObjectivesPanel targets={coach.targets} onChange={coach.setTarget} onReset={coach.resetTargets} />

      <details className="objectives-panel">
        <summary>Réglages avancés</summary>
        <div className="objective-row">
          <label>Probabilité de passer l'exo (par défaut, avant recalage)</label>
          <input
            type="number"
            step="0.001"
            value={coach.exoPassRate}
            onChange={(e) => coach.setExoPassRate(Number(e.target.value))}
          />
        </div>
        <div className="nage-record-actions">
          <button type="button" onClick={coach.undo} disabled={!coach.canUndo}>
            Annuler la dernière pose
          </button>
          <button type="button" onClick={coach.closeSession}>
            Atelier fermé (puits → 0)
          </button>
          <button type="button" className="danger" onClick={coach.resetToFresh}>
            Réinitialiser (anneau neuf)
          </button>
        </div>
      </details>

      <details className="objectives-panel">
        <summary>Journal des poses ({coach.journal.length})</summary>
        {coach.journal.length === 0 ? (
          <p className="objectives-hint">Aucune pose enregistrée pour l'instant.</p>
        ) : (
          <ul className="nage-journal">
            {coach.journal.map((entry) => (
              <li key={entry.id} className={`nage-journal-entry nage-journal-${entry.outcome}`}>
                <strong>{entry.rune}</strong> — {entry.outcome === 'passee' ? 'passée' : entry.outcome === 'passee_avec_perte' ? 'passée avec perte' : 'échec'}
                {entry.lostLines.length > 0 && <> (perte : {entry.lostLines.map((id) => LINES[id].label).join(', ')})</>}
                {' · '}puits {entry.puitsBefore.toFixed(1)} → {entry.puitsAfter.toFixed(1)}
              </li>
            ))}
          </ul>
        )}
      </details>
    </div>
  );
}
