import { useState } from 'react';
import { CoachPanel } from './components/CoachPanel';
import { Controls } from './components/Controls';
import { Counters } from './components/Counters';
import { EstimationTab } from './components/EstimationTab';
import { Gauges } from './components/Gauges';
import { HistoryTab } from './components/HistoryTab';
import { Journal } from './components/Journal';
import { LiveCoach } from './components/LiveCoach';
import { NageanneauCoach } from './components/NageanneauCoach';
import { ObjectivesPanel } from './components/ObjectivesPanel';
import { RuneGrid } from './components/RuneGrid';
import { useSimulatorSession } from './hooks/useSimulatorSession';

type Tab = 'entrainement' | 'estimation' | 'historique' | 'direct' | 'nageanneau';

export function App() {
  const [tab, setTab] = useState<Tab>('entrainement');
  const session = useSimulatorSession();

  return (
    <div className="app">
      <header className="app-header">
        <h1>Simulateur de forgemagie</h1>
        <p className="app-subtitle">
          {tab === 'nageanneau' ? 'Nageanneau (niveau 136) — exo PM' : 'Anneau Cérémonial du Seigneur des Rats (niveau 131) — exo PA'}
        </p>
        <nav className="tabs">
          <button className={tab === 'entrainement' ? 'active' : ''} onClick={() => setTab('entrainement')}>
            Entraînement
          </button>
          <button className={tab === 'estimation' ? 'active' : ''} onClick={() => setTab('estimation')}>
            Estimation
          </button>
          <button className={tab === 'historique' ? 'active' : ''} onClick={() => setTab('historique')}>
            Historique
          </button>
          <button className={tab === 'direct' ? 'active' : ''} onClick={() => setTab('direct')}>
            Coach en direct
          </button>
          <button className={tab === 'nageanneau' ? 'active' : ''} onClick={() => setTab('nageanneau')}>
            Nageanneau (PM)
          </button>
        </nav>
      </header>

      <main>
        {tab === 'entrainement' && (
          <div className="training-layout">
            <section className="sheet-column">
              <Gauges state={session.state} goals={session.goals} />
              <Controls
                onMonAnneauHdv={session.useMonAnneauHdv}
                onRandomRing={session.useRandomRing}
                onUndo={session.undo}
                onReset={session.reset}
                canUndo={session.canUndo}
              />
              <ObjectivesPanel goals={session.goals} onChange={session.setGoal} onReset={session.resetGoals} />
            </section>

            <section className="action-column">
              <h3>Coach : quoi poser maintenant</h3>
              <CoachPanel advice={session.advice} onApply={session.poseRune} />
              <p className="rune-grid-hint">
                Toutes les runes et leur % de réussite, pour référence — la rune encadrée en doré{' '}
                <span className="rune-grid-hint-badge">⭐ Conseillée</span> est celle à poser.
              </p>
              <RuneGrid state={session.state} recommendedRuneId={session.advice.rune?.id ?? null} onPose={session.poseRune} />
              <Counters journal={session.journal} />
            </section>

            <section className="journal-column">
              <h3>Journal des poses</h3>
              <Journal entries={session.journal} />
            </section>
          </div>
        )}

        {tab === 'estimation' && <EstimationTab currentState={session.state} goals={session.goals} />}

        {tab === 'historique' && <HistoryTab />}

        {tab === 'direct' && <LiveCoach goals={session.goals} />}

        {tab === 'nageanneau' && <NageanneauCoach />}
      </main>
    </div>
  );
}
