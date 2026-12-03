import React from 'react';
import { GameEngine } from '../game/GameEngine';
import { ARCHETYPES } from '../game/archetypes';
import { STAGES } from '../game/stages';
import { formatArcadeTime } from '../game/arcade';
import { Shield, Flame, Crown, Timer, Zap } from 'lucide-react';

// Mobile portrait layout v1: the App-level slim strips that replace the
// side cockpits. Rendered in the outer container's column flow — the top
// strip above the stage, the bottom strip below it — so they never cover
// the canvas. Fixed 48px height; App reserves the space in its scale
// calculation. Each strip re-renders on its own 500ms tick, like the
// in-stage HUDs.
const STRIP_CLASS =
  'w-[min(560px,94vw)] h-12 shrink-0 flex items-center gap-2 bg-slate-950/90 border border-slate-700/70 rounded-2xl px-3 shadow-lg backdrop-blur-md font-[\'Chakra_Petch\'] select-none';

function useStripTick() {
  const [, setTick] = React.useState(0);
  React.useEffect(() => {
    const id = setInterval(() => setTick((v) => v + 1), 500);
    return () => clearInterval(id);
  }, []);
}

const miniBar = (frac: number, tone: 'cyan' | 'red' | 'rose') => (
  <div className="h-2 flex-1 min-w-8 bg-slate-900 rounded-full overflow-hidden border border-slate-700/60">
    <div
      className={`h-full rounded-full transition-all duration-150 ${
        tone === 'cyan'
          ? 'bg-gradient-to-r from-emerald-500 via-cyan-400 to-cyan-300'
          : tone === 'red'
          ? 'bg-gradient-to-r from-red-600 via-rose-500 to-amber-500'
          : 'bg-gradient-to-r from-rose-600 to-rose-400'
      }`}
      style={{ width: `${Math.max(0, Math.min(100, frac * 100))}%` }}
    />
  </div>
);

export const PortraitTopStrip: React.FC<{ engine: GameEngine }> = ({ engine }) => {
  useStripTick();
  const mode = engine.arcadeMode ?? 'mega';
  const stageInfo = STAGES[Math.min(engine.currentStage - 1, STAGES.length - 1)];

  // Arcade: the top strip carries the mode's key info (the in-stage
  // banner still shows the order/mission detail).
  if (engine.mode === 'arcade') {
    const groggy = mode === 'mega' && !engine.megaBarrier;
    return (
      <div className={STRIP_CLASS}>
        {mode === 'mega' ? (
          <Crown className="w-4 h-4 text-rose-400 shrink-0" />
        ) : mode === 'rush' ? (
          <Timer className="w-4 h-4 text-amber-400 shrink-0" />
        ) : (
          <Shield className="w-4 h-4 text-cyan-400 shrink-0" />
        )}
        <span className="text-xs font-black tracking-wider text-white whitespace-nowrap">
          {mode === 'mega' ? '메가 보스' : mode === 'rush' ? '오더 러시' : '코어 디펜스'}
        </span>
        {mode === 'mega' && (
          <>
            {miniBar(engine.megaBossHp / 1000, 'red')}
            <span className="text-xs font-mono font-bold text-rose-200 tabular-nums whitespace-nowrap">
              {Math.round(engine.megaBossHp)}/1000 · {groggy ? '그로기 ×2.5' : '배리어 20%'}
            </span>
          </>
        )}
        {mode === 'rush' && (
          <span className="text-xs font-mono font-bold text-amber-200 tabular-nums whitespace-nowrap ml-auto">
            남은 {engine.rushTimeLeft.toFixed(1)}초 · {engine.rushScore.toLocaleString()}점
          </span>
        )}
        {mode === 'defense' && (
          <span className="text-xs font-mono font-bold text-cyan-200 tabular-nums whitespace-nowrap ml-auto">
            WAVE {engine.defenseWave} · 격파 {engine.defenseDestroyed} · 생존 {formatArcadeTime(engine.stats.gameDuration)}
          </span>
        )}
      </div>
    );
  }

  // Single / boss: enemy class chip + HP + core.
  const enemy = engine.enemy;
  const isBoss = enemy.isBoss;
  const chips = isBoss
    ? []
    : enemy.archetypes.slice(0, 2).map((id) => ARCHETYPES[id]);
  return (
    <div className={STRIP_CLASS}>
      <span className="w-2 h-2 rounded-full bg-red-500 animate-ping shrink-0" />
      <span
        className={`text-[11px] font-black tracking-wider whitespace-nowrap ${
          isBoss ? 'text-rose-400' : enemy.isSectorBoss ? 'text-purple-300' : 'text-red-400'
        }`}
      >
        {isBoss
          ? 'OMNI-OVERLORD [BOSS]'
          : enemy.isSectorBoss
          ? `섹터 보스 · STAGE ${engine.currentStage}`
          : `STAGE ${engine.currentStage} · ${stageInfo?.nameKo ?? 'HOSTILE'}`}
      </span>
      {chips.map((arch) => (
        <span
          key={arch.id}
          className="text-[10px] font-bold px-1.5 py-0.5 rounded tracking-wider uppercase whitespace-nowrap"
          style={{ backgroundColor: `${arch.color}25`, color: arch.color }}
        >
          {arch.nameKo}
        </span>
      ))}
      {miniBar(enemy.hp / enemy.maxHp, 'red')}
      <span className="text-xs font-mono font-bold text-white tabular-nums whitespace-nowrap">
        {Math.round(enemy.hp)}/{enemy.maxHp}
      </span>
      {miniBar(engine.enemyCore.hp / engine.enemyCore.maxHp, 'rose')}
      <span className="text-[10px] font-mono font-bold text-rose-300 tabular-nums whitespace-nowrap">
        CORE {Math.round(engine.enemyCore.hp)}/{engine.enemyCore.maxHp}
      </span>
    </div>
  );
};

export const PortraitBottomStrip: React.FC<{ engine: GameEngine }> = ({ engine }) => {
  useStripTick();
  const player = engine.player;
  const arch = ARCHETYPES[player.archetypeId];
  const mode = engine.arcadeMode ?? 'mega';
  const records = engine.arcadeRecords;

  // Arcade: one-line BEST under the player numbers (the full records
  // panel lives in the result modal). Cluster preview / dash / discard
  // cards are dropped in portrait — their state is on the joystick
  // buttons and the canvas cluster badge.
  const bestLine =
    engine.mode === 'arcade'
      ? mode === 'mega'
        ? `BEST ${records.megaBoss.bestTimeSec !== null ? formatArcadeTime(records.megaBoss.bestTimeSec) : '없음'} · 콤보 ${records.megaBoss.maxCombo} · 클리어 ${records.megaBoss.clearCount}회`
        : mode === 'rush'
        ? `BEST ${records.orderRush.bestScore.toLocaleString()}점 · 미션 ${records.orderRush.maxOrders}개`
        : `BEST WAVE ${records.meteorDefense.bestWave} · 생존 ${formatArcadeTime(records.meteorDefense.bestSurviveSec)}`
      : null;

  return (
    <div className={STRIP_CLASS}>
      <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping shrink-0" />
      <span
        className="text-[10px] font-bold px-1.5 py-0.5 rounded tracking-wider uppercase whitespace-nowrap"
        style={{ backgroundColor: `${arch.color}25`, color: arch.color }}
      >
        {engine.mode === 'arcade' ? '표준 기체' : `${arch.nameKo} · ${arch.name}`}
      </span>
      {miniBar(player.hp / player.maxHp, 'cyan')}
      <span className="text-xs font-mono font-bold text-white tabular-nums whitespace-nowrap">
        {Math.round(player.hp)}/{player.maxHp}
      </span>
      {(engine.mode !== 'arcade' || mode === 'defense') && (
        <>
          {miniBar(engine.playerCore.hp / engine.playerCore.maxHp, 'rose')}
          <span className="text-[10px] font-mono font-bold text-rose-300 tabular-nums whitespace-nowrap">
            CORE {Math.round(engine.playerCore.hp)}/{engine.playerCore.maxHp}
          </span>
        </>
      )}
      {engine.mode !== 'arcade' && engine.comboCount > 0 && (
        <span className="flex items-center gap-1 text-[11px] font-black text-amber-400 whitespace-nowrap ml-auto">
          <Flame className="w-3.5 h-3.5 animate-pulse" />
          COMBO {engine.comboCount} ×{engine.comboMultiplier.toFixed(1)}
        </span>
      )}
      {engine.mode === 'arcade' && mode === 'mega' && engine.comboCount > 0 && (
        <span className="flex items-center gap-1 text-[11px] font-black text-amber-400 whitespace-nowrap">
          <Flame className="w-3.5 h-3.5 animate-pulse" />
          COMBO {engine.comboCount}
        </span>
      )}
      {bestLine && (
        <span className="text-[10px] font-mono font-bold text-amber-400/90 tabular-nums whitespace-nowrap ml-auto flex items-center gap-1">
          <Zap className="w-3 h-3" />
          {bestLine}
        </span>
      )}
    </div>
  );
};
