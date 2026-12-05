import React, { useCallback, useEffect, useRef, useState } from 'react';
import { GameEngine } from '../game/GameEngine';
import {
  QA_ARCHETYPES,
  QA_GAMES_PER_MATCHUP,
  QA_STORAGE_KEY,
  QA_TOTAL_GAMES,
  QaMatchResult,
  QaRunState,
  QaSpeed,
  buildQaSchedule,
  clearQaRun,
  formatQaDuration,
  formatQaPercent,
  loadQaRun,
  qaFlaggedArchetypes,
  qaMatchupPair,
  qaMatchupStats,
  qaMatrix,
  qaWinRates,
  qaExtendedStats,
  saveQaRun,
} from '../game/qaSim';
import { ARCHETYPES } from '../game/archetypes';
import { soundManager } from '../audio/soundManager';

type QaPhase = 'idle' | 'running' | 'paused' | 'done';

interface QASimPanelProps {
  engine: GameEngine;
  onClose: () => void;
}

function initialPhase(run: QaRunState | null): QaPhase {
  if (!run || run.results.length === 0) return 'idle';
  if (run.results.length >= run.schedule.length) return 'done';
  return 'paused';
}

// QA SIM (2026-12-05): AI vs AI 밸런스 시뮬레이션 패널.
// 풀스크린 오버레이 — 켜놓고 지표만 본다. 엔진(캔버스)은 뒤에서
// 계속 돌고, 이 패널은 진행 상황·승률 매트릭스·매치업 통계를 보여준다.
export const QASimPanel: React.FC<QASimPanelProps> = ({ engine, onClose }) => {
  const [run, setRun] = useState<QaRunState | null>(() => loadQaRun());
  const [phase, setPhaseState] = useState<QaPhase>(() => initialPhase(loadQaRun()));
  const [speed, setSpeed] = useState<QaSpeed>(engine.qaSpeed);
  const [live, setLive] = useState({ gameTime: 0, p1Hp: 0, p1MaxHp: 130, p2Hp: 0, p2MaxHp: 130, status: 'title' });

  const runRef = useRef<QaRunState | null>(run);
  const phaseRef = useRef<QaPhase>(phase);
  const mountedRef = useRef(true);
  const savedVolRef = useRef<number | null>(null);

  const setPhase = (p: QaPhase) => {
    phaseRef.current = p;
    setPhaseState(p);
  };
  const setRunBoth = (r: QaRunState | null) => {
    runRef.current = r;
    setRun(r);
  };

  const muteSound = () => {
    if (savedVolRef.current === null) {
      savedVolRef.current = soundManager.getVolume();
      soundManager.setVolume(0);
    }
  };
  const restoreSound = () => {
    if (savedVolRef.current !== null) {
      soundManager.setVolume(savedVolRef.current);
      savedVolRef.current = null;
    }
  };

  // 한 판 종료: 결과 기록 → 저장 → 다음 판 시작 또는 완료.
  // 엔진 update() 안에서 동기 호출되므로 ref로 최신 상태를 읽는다.
  const handleMatchEnd = useCallback(
    (result: QaMatchResult) => {
      if (!mountedRef.current) return;
      const current = runRef.current;
      if (!current || phaseRef.current !== 'running') return;
      const next: QaRunState = { ...current, results: [...current.results, result] };
      if (next.results.length >= next.schedule.length) {
        next.finishedAt = new Date().toISOString();
        setRunBoth(next);
        saveQaRun(next);
        engine.onQaMatchEnd = null;
        setPhase('done');
        restoreSound();
        return;
      }
      setRunBoth(next);
      saveQaRun(next);
      const g = next.schedule[next.results.length];
      engine.startQaMatch(g.p1, g.p2, g.matchupIndex, g.gameIndex);
    },
    [engine]
  );

  const startGameAt = useCallback(
    (state: QaRunState) => {
      const g = state.schedule[state.results.length];
      engine.onQaMatchEnd = handleMatchEnd;
      engine.startQaMatch(g.p1, g.p2, g.matchupIndex, g.gameIndex);
    },
    [engine, handleMatchEnd]
  );

  const handleStartFresh = () => {
    const fresh: QaRunState = {
      schedule: buildQaSchedule(),
      results: [],
      startedAt: new Date().toISOString(),
      finishedAt: null,
    };
    setRunBoth(fresh);
    saveQaRun(fresh);
    muteSound();
    setPhase('running');
    startGameAt(fresh);
  };

  const handleResume = () => {
    const current = runRef.current;
    if (!current || current.results.length >= current.schedule.length) return;
    muteSound();
    setPhase('running');
    startGameAt(current);
  };

  const handleStop = useCallback(() => {
    engine.onQaMatchEnd = null;
    engine.stopQa();
    restoreSound();
    setPhase('paused');
  }, [engine]);

  const handleClose = () => {
    if (phaseRef.current === 'running') handleStop();
    else restoreSound();
    engine.onQaMatchEnd = null;
    onClose();
  };

  const handleDownload = () => {
    const current = runRef.current;
    if (!current || current.results.length === 0) return;
    const blob = new Blob([JSON.stringify(current, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
    a.href = url;
    a.download = `grid-shooter-qa-sim-${stamp}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSpeed = (s: QaSpeed) => {
    setSpeed(s);
    engine.qaSpeed = s;
  };

  // 언마운트 시: 콜백 해제 + 볼륨 복원.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      engine.onQaMatchEnd = null;
      if (savedVolRef.current !== null) {
        soundManager.setVolume(savedVolRef.current);
        savedVolRef.current = null;
      }
    };
  }, [engine]);

  // 실행 중 라이브 표시 (0.5초마다 엔진 상태 읽기).
  useEffect(() => {
    if (phase !== 'running') return;
    const id = window.setInterval(() => {
      setLive({
        gameTime: engine.gameTime,
        p1Hp: engine.player.hp,
        p1MaxHp: engine.player.maxHp,
        p2Hp: engine.enemy.hp,
        p2MaxHp: engine.enemy.maxHp,
        status: engine.status,
      });
    }, 500);
    return () => window.clearInterval(id);
  }, [phase, engine]);

  const results = run?.results ?? [];
  const matrix = qaMatrix(results);
  const winRates = qaWinRates(results);
  const flagged = qaFlaggedArchetypes(winRates);
  const extended = qaExtendedStats(results);
  const done = results.length;
  const current = phase === 'running' && run ? run.schedule[results.length] : null;
  const archName = (a: string) => ARCHETYPES[a as keyof typeof ARCHETYPES]?.nameKo ?? a;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[#07090F]/97 backdrop-blur-sm font-['Chakra_Petch'] text-slate-200">
      <div className="max-w-6xl mx-auto px-6 py-6">
        {/* 헤더 */}
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-2xl font-black tracking-widest text-cyan-400">QA SIM · AI 대결 시뮬레이션</h2>
          <button
            onClick={handleClose}
            className="px-4 py-2 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold cursor-pointer"
          >
            닫기 ✕
          </button>
        </div>
        <p className="text-sm text-slate-400 mb-1 break-keep">
          7개 직업 전 조합(거울전 포함 28개 매치업 × {QA_GAMES_PER_MATCHUP}판 = {QA_TOTAL_GAMES}판). 양쪽 모두 AI 레벨 3,
          직군별 체력 130/105, 코어 320 고정. 켜놓고 지표만 받아보는 용도입니다.
        </p>
        <p className="text-sm text-amber-300 mb-5 break-keep">
          ⚠ 탭을 켜둔 채로 두세요. 탭이 백그라운드에 가면 실행이 멈춥니다. 결과는 {QA_STORAGE_KEY}에 저장되어
          새로고침 후에도 이어볼 수 있습니다.
        </p>

        {/* 컨트롤 */}
        <div className="flex flex-wrap items-center gap-3 mb-5">
          <button
            onClick={handleStartFresh}
            disabled={phase === 'running'}
            className="px-5 py-2.5 rounded-full bg-cyan-500 hover:bg-cyan-400 disabled:bg-slate-700 disabled:text-slate-500 text-slate-950 font-bold cursor-pointer"
          >
            처음부터 시작
          </button>
          <button
            onClick={handleResume}
            disabled={phase === 'running' || !run || done >= (run?.schedule.length ?? 0)}
            className="px-5 py-2.5 rounded-full bg-slate-800 hover:bg-slate-700 disabled:bg-slate-800 disabled:text-slate-600 text-slate-200 font-bold cursor-pointer"
          >
            재개 ({done}/{run?.schedule.length ?? QA_TOTAL_GAMES})
          </button>
          <button
            onClick={handleStop}
            disabled={phase !== 'running'}
            className="px-5 py-2.5 rounded-full bg-rose-600 hover:bg-rose-500 disabled:bg-slate-800 disabled:text-slate-600 text-white font-bold cursor-pointer"
          >
            중지
          </button>
          <div className="flex items-center gap-1 ml-2">
            <span className="text-sm text-slate-400 mr-1">배속</span>
            {([1, 2, 4] as QaSpeed[]).map((s) => (
              <button
                key={s}
                onClick={() => handleSpeed(s)}
                className={`px-3 py-1.5 rounded-full text-sm font-bold border cursor-pointer ${
                  speed === s
                    ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-300'
                    : 'bg-slate-800 border-slate-600 text-slate-400'
                }`}
              >
                {s}x
              </button>
            ))}
          </div>
          <button
            onClick={handleDownload}
            disabled={results.length === 0}
            className="px-5 py-2.5 rounded-full bg-slate-800 hover:bg-slate-700 disabled:bg-slate-800 disabled:text-slate-600 text-slate-200 font-bold cursor-pointer"
          >
            결과 JSON 다운로드
          </button>
          {run && (
            <button
              onClick={() => {
                if (phase === 'running') handleStop();
                clearQaRun();
                setRunBoth(null);
                setPhase('idle');
              }}
              className="px-4 py-2 rounded-full bg-transparent border border-slate-700 hover:border-slate-500 text-slate-400 text-sm cursor-pointer"
            >
              저장된 결과 지우기
            </button>
          )}
        </div>

        {/* 진행 상황 */}
        <div className="mb-5">
          <div className="flex justify-between text-sm mb-1">
            <span>
              진행: {done}/{run?.schedule.length ?? QA_TOTAL_GAMES}판
              {phase === 'done' && <span className="text-emerald-400 font-bold ml-2">완료!</span>}
              {phase === 'paused' && done > 0 && <span className="text-slate-400 ml-2">일시정지 중</span>}
            </span>
            <span className="text-slate-400">
              {run ? `시작 ${new Date(run.startedAt).toLocaleString('ko-KR')}` : '저장된 실행 없음'}
              {run?.finishedAt ? ` · 완료 ${new Date(run.finishedAt).toLocaleString('ko-KR')}` : ''}
            </span>
          </div>
          <div className="w-full h-3 bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-cyan-500 transition-all"
              style={{ width: `${((done / (run?.schedule.length ?? QA_TOTAL_GAMES)) * 100).toFixed(1)}%` }}
            />
          </div>
        </div>

        {/* 현재 대결 (실행 중) */}
        {current && (
          <div className="mb-6 bg-slate-900/80 border border-slate-800 rounded-2xl px-5 py-4">
            <div className="flex flex-wrap items-center gap-4">
              <span className="text-lg font-bold">
                {archName(current.p1)} <span className="text-slate-500">vs</span> {archName(current.p2)}
              </span>
              <span className="text-sm text-slate-400">
                매치업 {current.matchupIndex + 1}/28 · {current.gameIndex + 1}판/{QA_GAMES_PER_MATCHUP}
              </span>
              <span className="text-sm tabular-nums text-slate-300">
                {formatQaDuration(live.gameTime)} 경과
              </span>
              {live.status === 'paused' && (
                <span className="text-sm text-amber-300">일시정지 중 — ESC 또는 재개 버튼으로 계속</span>
              )}
              <span className="text-sm tabular-nums ml-auto">
                P1 HP {live.p1Hp}/{live.p1MaxHp} · P2 HP {live.p2Hp}/{live.p2MaxHp}
              </span>
            </div>
            <div className="flex gap-2 mt-3">
              <div className="flex-1 h-2.5 bg-slate-800 rounded-full overflow-hidden">
                <div className="h-full bg-cyan-400" style={{ width: `${(live.p1Hp / live.p1MaxHp) * 100}%` }} />
              </div>
              <div className="flex-1 h-2.5 bg-slate-800 rounded-full overflow-hidden">
                <div className="h-full bg-rose-400" style={{ width: `${(live.p2Hp / live.p2MaxHp) * 100}%` }} />
              </div>
            </div>
          </div>
        )}

        {/* v3.1 확장 지표 */}
        {done > 0 && (
          <div className="mb-6 bg-slate-900/80 border border-slate-800 rounded-2xl px-5 py-4">
            <h3 className="font-bold text-cyan-300 mb-2">확장 지표 <span className="text-sm font-normal text-slate-400">({extended.games}판 집계)</span></h3>
            <div className="flex flex-wrap gap-x-8 gap-y-1 text-sm tabular-nums">
              <span>캐릭터 단발 최대 <b className="text-white">{extended.maxSingleHitPlayer}</b> <span className="text-slate-500">(소프트캡 42)</span></span>
              <span>코어 단발 최대 <b className="text-white">{extended.maxSingleHitCore}</b> <span className="text-slate-500">(소프트캡 70)</span></span>
              <span>코어 붕괴율 <b className="text-white">{extended.coreCollapseRate !== null ? `${Math.round(extended.coreCollapseRate * 100)}%` : '—'}</b></span>
              <span>판당 평균 실드 획득 <b className="text-white">{extended.avgShieldGained !== null ? extended.avgShieldGained.toFixed(1) : '—'}</b></span>
              <span>판당 평균 발사 <b className="text-white">{extended.avgLaunchesPerMatch !== null ? extended.avgLaunchesPerMatch.toFixed(1) : '—'}</b></span>
            </div>
          </div>
        )}

        {/* 이상 신호 */}
        {flagged.length > 0 && (
          <div className="mb-6 bg-rose-950/50 border border-rose-800 rounded-2xl px-5 py-4">
            <h3 className="font-bold text-rose-300 mb-2">⚠ 이상 신호 (승률 65% 초과 또는 35% 미만)</h3>
            <div className="flex flex-wrap gap-2">
              {flagged.map((f) => (
                <span
                  key={f.arch}
                  className={`px-3 py-1 rounded-full text-sm font-bold ${
                    f.direction === 'high' ? 'bg-rose-500/20 text-rose-300' : 'bg-amber-500/20 text-amber-300'
                  }`}
                >
                  {archName(f.arch)} {Math.round(f.rate * 100)}% {f.direction === 'high' ? '↑ 너무 셈' : '↓ 너무 약함'}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* 승률 매트릭스 */}
        <h3 className="font-bold text-lg mb-2">승률 매트릭스 <span className="text-sm font-normal text-slate-400">(행이 열을 상대로 거둔 승률 · 거울전은 P1 사이드 승률)</span></h3>
        <div className="overflow-x-auto mb-6">
          <table className="border-collapse text-center text-sm">
            <thead>
              <tr>
                <th className="p-2 text-slate-500 font-normal">행 \ 열</th>
                {QA_ARCHETYPES.map((c) => (
                  <th key={c} className="p-2 min-w-[76px]">
                    <span className="block font-bold" style={{ color: ARCHETYPES[c].color }}>{archName(c)}</span>
                    <span className="block text-xs font-normal text-slate-400">
                      {formatQaPercent(winRates[c].rate)} ({winRates[c].wins}/{winRates[c].games})
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {QA_ARCHETYPES.map((r) => (
                <tr key={r}>
                  <th className="p-2 text-left">
                    <span className="font-bold" style={{ color: ARCHETYPES[r].color }}>{archName(r)}</span>
                  </th>
                  {QA_ARCHETYPES.map((c) => {
                    const cell = matrix[r][c];
                    const rate = cell.games > 0 ? cell.wins / cell.games : null;
                    const hot = rate !== null && r !== c && (rate > 0.65 || rate < 0.35) && cell.games >= 5;
                    return (
                      <td
                        key={c}
                        className={`p-2 border border-slate-800 ${r === c ? 'bg-slate-900/60' : ''} ${
                          hot ? 'bg-rose-950/60' : ''
                        }`}
                      >
                        {cell.games === 0 ? (
                          <span className="text-slate-600">—</span>
                        ) : (
                          <>
                            <span className={`font-bold ${rate !== null && rate > 0.65 ? 'text-rose-300' : rate !== null && rate < 0.35 ? 'text-amber-300' : ''}`}>
                              {formatQaPercent(rate)}
                            </span>
                            <span className="block text-xs text-slate-400">
                              {cell.wins}/{cell.games}
                            </span>
                          </>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* 매치업별 통계 */}
        <h3 className="font-bold text-lg mb-2">매치업별 통계</h3>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="text-slate-400 text-left">
                <th className="p-2 border-b border-slate-800">매치업</th>
                <th className="p-2 border-b border-slate-800">전적</th>
                <th className="p-2 border-b border-slate-800">평균 시간</th>
                <th className="p-2 border-b border-slate-800">평균 데미지</th>
                <th className="p-2 border-b border-slate-800">KO</th>
                <th className="p-2 border-b border-slate-800">코어 파괴</th>
                <th className="p-2 border-b border-slate-800">무승부</th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: 28 }, (_, i) => {
                const [a, b] = qaMatchupPair(i);
                const st = qaMatchupStats(results, i);
                const cellA = matrix[a][b];
                const cellB = matrix[b][a];
                return (
                  <tr key={i} className="border-b border-slate-800/60">
                    <td className="p-2">
                      <span style={{ color: ARCHETYPES[a].color }}>{archName(a)}</span>
                      <span className="text-slate-500"> vs </span>
                      <span style={{ color: ARCHETYPES[b].color }}>{archName(b)}</span>
                      {a === b && <span className="text-slate-500 text-xs"> (거울전)</span>}
                    </td>
                    <td className="p-2 tabular-nums">
                      {st.games === 0 ? '—' : a === b ? `${cellA.wins}승(P1) / ${st.games}판` : `${cellA.wins} : ${cellB.wins}`}
                    </td>
                    <td className="p-2 tabular-nums">{st.avgDurationSec === null ? '—' : formatQaDuration(st.avgDurationSec)}</td>
                    <td className="p-2 tabular-nums">{st.avgDamage === null ? '—' : Math.round(st.avgDamage)}</td>
                    <td className="p-2 tabular-nums">{st.koShare === null ? '—' : `${Math.round(st.koShare * 100)}%`}</td>
                    <td className="p-2 tabular-nums">{st.coreShare === null ? '—' : `${Math.round(st.coreShare * 100)}%`}</td>
                    <td className="p-2 tabular-nums">{st.drawShare === null ? '—' : `${Math.round(st.drawShare * 100)}%`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
