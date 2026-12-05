import React, { useCallback, useEffect, useRef, useState } from 'react';
import { GameEngine, GameStatus } from './game/GameEngine';
import { GameHUD } from './components/GameHUD';
import { ArcadeHUD } from './components/ArcadeHUD';
import { RoyaleHUD } from './components/RoyaleHUD';
import { RoyalePlayerInfo } from './game/royale';
import { ArcadeModeId } from './game/arcade';
import { TitleScreen } from './components/TitleScreen';
import { GameOverModal } from './components/GameOverModal';
import { StageClearModal } from './components/StageClearModal';
import { StageSelectModal } from './components/StageSelectModal';
import { CharacterSelectModal } from './components/CharacterSelectModal';
import { OnlineRoomModal } from './components/OnlineRoomModal';
import { OnscreenControls } from './components/OnscreenControls';
import { MobileJoystickControls } from './components/MobileJoystickControls';
import { PortraitTopStrip, PortraitBottomStrip } from './components/PortraitStrips';
import { QASimPanel } from './components/QASimPanel';
import { ArchetypeId, GameMode } from './types/game';
import { soundManager } from './audio/soundManager';
import { EffectQuality } from './game/ParticleSystem';
import { recordLastSingle } from './game/campaign';

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);

  const [gameStatus, setGameStatus] = useState<GameStatus>('title');
  const [selectedMode, setSelectedMode] = useState<GameMode>('single');
  const [stageNum, setStageNum] = useState<number>(1);
  const [showCharSelect, setShowCharSelect] = useState<boolean>(false);
  const [showStageSelect, setShowStageSelect] = useState<boolean>(false);
  const [showOnlineModal, setShowOnlineModal] = useState<boolean>(false);
  const [onlineModalMode, setOnlineModalMode] = useState<'duel' | 'royale'>('duel');
  const [initialRoomCode, setInitialRoomCode] = useState<string>('');
  // QA SIM (2026-12-05): AI vs AI 밸런스 시뮬레이션 패널.
  const [qaOpen, setQaOpen] = useState<boolean>(false);
  const [, setTick] = useState(0);

  // v2.2 Phase 2: pause-menu SFX volume + shake toggle (mirrored from the
  // engine's saved settings whenever the pause modal opens).
  const [sfxVolume, setSfxVolume] = useState(0.8);
  const [shakeOn, setShakeOn] = useState(true);
  // Optimization (2.1): pause-menu effect quality (same mirroring).
  const [effectQuality, setEffectQuality] = useState<EffectQuality>('medium');
  // v2.2 Phase 2: result modals lock input for 0.6s after appearing.
  const resultShownAtRef = useRef(0);

  // Check URL query parameters for invite link ?room=CODE[&mode=royale]
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const roomParam = params.get('room');
      if (roomParam) {
        setInitialRoomCode(roomParam.toUpperCase());
        setOnlineModalMode(params.get('mode') === 'royale' ? 'royale' : 'duel');
        setShowOnlineModal(true);
      }
      // QA SIM: ?qa=1 로도 진입 가능.
      if (params.get('qa') === '1') {
        setQaOpen(true);
      }
    } catch {
      // Ignore
    }
  }, []);

  // Initialize GameEngine once
  useEffect(() => {
    const engine = new GameEngine(() => {
      setGameStatus(engine.status);
      setStageNum(engine.currentStage);
      setTick((t) => (t + 1) % 1000);
    });
    engineRef.current = engine;

    if (canvasRef.current) {
      engine.init(canvasRef.current);
    }

    return () => {
      engine.destroy();
    };
  }, []);

  // 16:9 Responsive scale calculation
  const [scale, setScale] = useState(1);
  // Mobile portrait joystick: shown only when the viewport is taller than
  // wide (ratio only, touch device or not). Rotations/resizes switch it
  // immediately. stageBottom is the measured bottom edge of the stage
  // container, used to park the controls in the band below the stage
  // (portrait: below the bottom strip) instead of on top of the canvas.
  const [isPortrait, setIsPortrait] = useState<boolean>(
    () => typeof window !== 'undefined' && window.innerHeight > window.innerWidth
  );
  // v2.2 Phase 2: touch pads only on coarse-pointer devices.
  const [isCoarsePointer, setIsCoarsePointer] = useState<boolean>(
    () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches
  );
  const [stageBottom, setStageBottom] = useState(0);

  // Mobile portrait layout v1: the 1080x1080 square world, single/boss/
  // arcade only. Online, royale and local 2P keep the 16:9 world — their
  // move sync is world-pixel based, so a different world width would
  // desync the peer. During a battle the engine's mode decides; on the
  // title screen the selected mode decides.
  const activeMode: GameMode =
    gameStatus !== 'title' && engineRef.current ? engineRef.current.mode : selectedMode;
  const portraitActive =
    isPortrait && (activeMode === 'single' || activeMode === 'boss' || activeMode === 'arcade');

  useEffect(() => {
    const handleResize = () => {
      if (!containerRef.current) return;
      const windowW = window.innerWidth;
      const windowH = window.innerHeight;

      if (portraitActive) {
        // Portrait world is a 1080x1080 square. The scale is width-based
        // on phones; on near-square windows the height term caps it so
        // the strips (48px x2 + 8px gaps) and a 150px joystick band
        // still fit below the stage (262px reserve). The stage itself
        // is never shrunk to make room — the band goes compact instead.
        const vh = window.visualViewport?.height ?? window.innerHeight;
        const scaleX = windowW / 1080;
        const scaleY = Math.max(0, (vh - 262) / 1080);
        setScale(Math.min(scaleX, scaleY));
      } else {
        const targetW = 1920;
        const targetH = 1080;

        const scaleX = windowW / targetW;
        const scaleY = windowH / targetH;
        const nextScale = Math.min(scaleX, scaleY);
        setScale(nextScale);
      }
      setIsPortrait(windowH > windowW);
      setIsCoarsePointer(window.matchMedia('(pointer: coarse)').matches);
    };

    handleResize();
    window.addEventListener('resize', handleResize);
    // The phone toolbar showing/hiding changes the visual viewport;
    // re-run the scale so the stage + strips + band keep fitting.
    window.visualViewport?.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.visualViewport?.removeEventListener('resize', handleResize);
    };
  }, [portraitActive]);

  // Rotation between the landscape and portrait worlds: switch the
  // engine layout (characters keep their cell, projectiles shift by the
  // origin delta) and pause a running battle so the switch never lands
  // mid-flight. Online/royale/local-2P never enter portrait, so their
  // sync is untouched.
  const prevPortraitActiveRef = useRef(portraitActive);
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const changed = prevPortraitActiveRef.current !== portraitActive;
    prevPortraitActiveRef.current = portraitActive;
    engine.setPortraitLayout(portraitActive);
    if (changed && gameStatus === 'playing') {
      engine.togglePause();
      setGameStatus('paused');
    }
  }, [portraitActive, gameStatus]);

  // Measure the stage container's actual position (transform-aware) so
  // the mobile controls sit in the real band below it.
  useEffect(() => {
    const measure = () => {
      if (stageRef.current) {
        setStageBottom(stageRef.current.getBoundingClientRect().bottom);
      }
    };
    measure();
    const raf = requestAnimationFrame(measure);
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', measure);
    };
  }, [scale, isPortrait, gameStatus, portraitActive]);

  // v2.2 Phase 2: mirror the engine's saved settings into the pause menu.
  useEffect(() => {
    if (gameStatus === 'paused' && engineRef.current) {
      setSfxVolume(soundManager.getVolume());
      setShakeOn(engineRef.current.shakeEnabled);
      setEffectQuality(engineRef.current.effectQuality);
    }
  }, [gameStatus]);

  // v2.2 Phase 2: result modals lock input for 0.6s after appearing.
  useEffect(() => {
    if (gameStatus === 'victory' || gameStatus === 'defeat' || gameStatus === 'stage_clear') {
      resultShownAtRef.current = performance.now();
    }
  }, [gameStatus]);

  // v2.2 Phase 2: result-screen + pause shortcuts. [R] restarts on
  // defeat (and from pause); [Space] advances on victory/stage_clear.
  // The 0.6s lock above stops a stray key from skipping the modal.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (gameStatus === 'paused') {
        if (e.code === 'KeyR') {
          engineRef.current?.restartCurrentBattle();
          setGameStatus(engineRef.current?.status ?? 'playing');
        }
        return;
      }
      if (gameStatus === 'victory' || gameStatus === 'defeat' || gameStatus === 'stage_clear') {
        if (performance.now() - resultShownAtRef.current < 600) return;
        if (e.code === 'KeyR' && gameStatus === 'defeat') {
          engineRef.current?.restartCurrentBattle();
          setGameStatus(engineRef.current?.status ?? 'playing');
          return;
        }
        if (e.code === 'Space') {
          e.preventDefault();
          if (gameStatus === 'stage_clear') {
            engineRef.current?.advanceToNextStage();
            setStageNum(engineRef.current?.currentStage || 1);
            setGameStatus('playing');
          } else if (gameStatus === 'victory') {
            const eng = engineRef.current;
            if (eng && eng.mode === 'single' && eng.currentStage < 30) {
              eng.advanceToNextStage();
              setStageNum(eng.currentStage || 1);
              setGameStatus('playing');
            } else {
              eng?.restartCurrentBattle();
              setGameStatus(eng?.status ?? 'playing');
            }
          }
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [gameStatus]);

  const handleSelectMode = (mode: GameMode) => {
    setSelectedMode(mode);
    if (mode === 'single') {
      // v2.3: pick a stage first (unlocked stages only), then a character.
      setShowStageSelect(true);
      return;
    }
    setStageNum(mode === 'boss' ? 30 : 1);
    setShowCharSelect(true);
  };

  // ARCADE: 아키타입 선택을 거치지 않고 표준 기체로 바로 진입한다.
  const handleSelectArcade = (mode: ArcadeModeId) => {
    setSelectedMode('arcade');
    engineRef.current?.startArcade(mode);
    setGameStatus('playing');
  };

  const handleSelectStage = (stage: number) => {
    setStageNum(stage);
    setShowStageSelect(false);
    setShowCharSelect(true);
  };

  const handleRestartCampaign = () => {
    setSelectedMode('single');
    setStageNum(1);
    setShowCharSelect(true);
  };

  const handleDeployCharacter = (p1Arch: ArchetypeId, p2Arch: ArchetypeId) => {
    setShowCharSelect(false);
    // v3.0 Phase 2: remember the last single deploy for the title
    // screen's one-click quick entry.
    if (selectedMode === 'single') recordLastSingle(stageNum, p1Arch);
    engineRef.current?.startGame(selectedMode, stageNum, p1Arch, p2Arch);
    setGameStatus('playing');
  };

  // v3.0 Phase 2: title-screen quick entry — straight into the last
  // single stage with the last archetype, no modals. A stage-1 start
  // begins a fresh no-continue run (startGame rule); a later stage
  // abandons any active run, same as picking it in the stage modal.
  const handleQuickSingle = (stage: number, arch: ArchetypeId) => {
    setSelectedMode('single');
    setStageNum(stage);
    recordLastSingle(stage, arch);
    engineRef.current?.startGame('single', stage, arch, arch);
    setGameStatus('playing');
  };

  // Stable identity on purpose: OnlineRoomModal's effect depends on this
  // callback, and a fresh function every App render would make the modal
  // re-register its network handlers mid-battle, overwriting the engine's
  // onPeerLeft handler. With useCallback the modal registers once.
  const handleStartOnlineBattle = useCallback(
    (
      role: 'p1' | 'p2',
      roomCode: string,
      p1Arch: ArchetypeId,
      p2Arch: ArchetypeId,
      seed: number = Date.now()
    ) => {
      setShowOnlineModal(false);
      engineRef.current?.startOnlineGame(role, roomCode, p1Arch, p2Arch, seed);
      setGameStatus('playing');
    },
    []
  );

  // GRID ROYALE (v2.4): same stability requirement as the duel callback —
  // OnlineRoomModal's effect depends on it.
  const handleStartRoyaleBattle = useCallback(
    (players: RoyalePlayerInfo[], myId: string, seed: number) => {
      setShowOnlineModal(false);
      engineRef.current?.startRoyaleGame(players, myId, seed);
      setGameStatus('playing');
    },
    []
  );

  const handleNextStage = () => {
    engineRef.current?.advanceToNextStage();
    setStageNum(engineRef.current?.currentStage || 1);
    setGameStatus('playing');
  };

  const handleTogglePause = () => {
    if (!engineRef.current) return;
    // togglePause() itself blocks pausing during online battles.
    engineRef.current.togglePause();
    setGameStatus(engineRef.current.status);
  };

  const handleRestart = () => {
    if (engineRef.current) {
      engineRef.current.restartCurrentBattle();
      setGameStatus(engineRef.current.status);
    }
  };

  // v2.2 Phase 2: pause-menu SFX volume + shake toggle handlers.
  const handleVolumeChange = (v: number) => {
    setSfxVolume(v);
    engineRef.current?.setSfxVolume(v);
  };

  const handleToggleShake = () => {
    engineRef.current?.toggleShake();
    setShakeOn(engineRef.current?.shakeEnabled ?? true);
  };

  // Optimization (2.1): pause-menu effect quality — applies immediately
  // (engine updates the particle pool) and persists via saveSettings.
  const handleEffectQuality = (q: EffectQuality) => {
    engineRef.current?.setEffectQuality(q);
    setEffectQuality(engineRef.current?.effectQuality ?? q);
  };

  const handleReturnToTitle = () => {
    if (engineRef.current) {
      engineRef.current.returnToTitle();
    }
    setGameStatus('title');
  };

  return (
    <div
      ref={containerRef}
      className={`relative w-screen h-screen bg-[#07090F] flex overflow-hidden gap-2 ${
        portraitActive ? 'flex-col items-center justify-start' : 'items-center justify-center'
      }`}
      style={{ height: '100dvh' }}
    >
      {/* Mobile portrait v1: the top strip sits above the stage in the
          column flow (in-game only); the bottom strip + joystick band
          follow below it. */}
      {portraitActive &&
        (gameStatus === 'playing' || gameStatus === 'paused' || gameStatus === 'slowmo') &&
        engineRef.current && <PortraitTopStrip engine={engineRef.current} />}

      {/* Letterboxed Game Container — 1920x1080 landscape, 1080x1080
          square in the portrait world (Y geometry identical). */}
      <div
        ref={stageRef}
        className="relative shadow-2xl bg-slate-950 overflow-hidden"
        style={{
          width: portraitActive ? '1080px' : '1920px',
          height: '1080px',
          transform: `scale(${scale})`,
          transformOrigin: 'center center',
          flexShrink: 0,
        }}
      >
        {/* Isolated Canvas for 60fps Game Loop */}
        <canvas
          ref={canvasRef}
          width={portraitActive ? 1080 : 1920}
          height={1080}
          className="absolute inset-0 block w-full h-full"
        />

        {/* Title Screen */}
        {gameStatus === 'title' && (
          <TitleScreen
            onSelectMode={handleSelectMode}
            onQuickSingle={handleQuickSingle}
            onSelectArcade={handleSelectArcade}
            onOpenOnlineModal={() => {
              setOnlineModalMode('duel');
              setShowOnlineModal(true);
            }}
            onOpenRoyaleModal={() => {
              setOnlineModalMode('royale');
              setShowOnlineModal(true);
            }}
            onOpenQa={() => setQaOpen(true)}
          />
        )}

        {/* Online 1v1 Room Lobby Modal (duel + GRID ROYALE) */}
        <OnlineRoomModal
          isOpen={showOnlineModal}
          initialRoomCode={initialRoomCode}
          mode={onlineModalMode}
          onClose={() => setShowOnlineModal(false)}
          onStartOnlineBattle={handleStartOnlineBattle}
          onStartRoyaleBattle={handleStartRoyaleBattle}
        />

        {/* Stage Select (Single Campaign, v2.3) */}
        <StageSelectModal
          isOpen={showStageSelect}
          onSelectStage={handleSelectStage}
          onClose={() => setShowStageSelect(false)}
        />

        {/* Offline Character Selection Screen */}
        <CharacterSelectModal
          isOpen={showCharSelect}
          gameMode={selectedMode}
          stageNum={stageNum}
          onDeploy={handleDeployCharacter}
          onClose={() => setShowCharSelect(false)}
        />

        {/* Active HUD & In-Game UI (QA SIM 실행 중에는 패널이 대신한다) */}
        {(gameStatus === 'playing' || gameStatus === 'paused' || gameStatus === 'slowmo') && engineRef.current && !qaOpen && (
          <>
            {engineRef.current.mode === 'royale' ? (
              <RoyaleHUD
                engine={engineRef.current}
                onRestart={handleRestart}
                onReturnToTitle={handleReturnToTitle}
              />
            ) : engineRef.current.mode === 'arcade' ? (
              <ArcadeHUD
                engine={engineRef.current}
                portrait={portraitActive}
                onTogglePause={handleTogglePause}
                onRestart={handleRestart}
                onReturnToTitle={handleReturnToTitle}
              />
            ) : (
              <GameHUD
                engine={engineRef.current}
                portrait={portraitActive}
                onTogglePause={handleTogglePause}
                onRestart={handleRestart}
                onReturnToTitle={handleReturnToTitle}
              />
            )}
            {/* Virtual Controls for Touch Screens (landscape/tablet only;
                portrait uses the joystick controls below the stage).
                v2.2 Phase 2: only on coarse-pointer devices — a desktop
                landscape window no longer gets the touch pads. */}
            {!isPortrait && isCoarsePointer && <OnscreenControls engine={engineRef.current} />}
          </>
        )}

        {/* Pause Overlay (v2.2 Phase 2: visual keymap + SFX volume +
            shake toggle + restart) — QA SIM 실행 중에는 패널이 대신한다 */}
        {gameStatus === 'paused' && !qaOpen && (
          <div className="absolute inset-0 bg-slate-950/70 backdrop-blur-sm z-30 flex flex-col items-center justify-center font-['Chakra_Petch']">
            <h2 className="text-4xl font-black text-cyan-400 tracking-widest uppercase mb-4">
              SIMULATION PAUSED
            </h2>
            <p className="text-slate-300 text-sm mb-5">Press [Esc] or [P] to resume operation</p>
            {/* Visual keymap */}
            <div className="grid grid-cols-2 gap-x-8 gap-y-1.5 text-sm text-slate-300 mb-5 bg-slate-900/80 border border-slate-800 rounded-2xl px-5 py-4 break-keep">
              <span><b className="text-white">WASD / 방향키</b> 이동</span>
              <span><b className="text-white">SPACE</b> 발사</span>
              {engineRef.current?.mode !== 'arcade' && (
                <span><b className="text-white">Q / Ctrl</b> 스킬</span>
              )}
              <span><b className="text-white">Shift</b> 대시</span>
              <span><b className="text-white">X / E</b> 디스카드</span>
              {engineRef.current?.mode !== 'arcade' && (
                <span><b className="text-white">1~7</b> 직업 전환</span>
              )}
              <span><b className="text-white">ESC / P</b> 일시정지</span>
              <span><b className="text-white">R</b> 재시작</span>
              {engineRef.current?.mode === 'arcade' && (
                <span className="text-slate-400">표준 기체: 스킬·직업 전환 없음</span>
              )}
            </div>
            {/* SFX volume + shake toggle */}
            <div className="flex items-center gap-6 mb-6">
              <label className="flex items-center gap-2 text-sm text-slate-300">
                SFX 볼륨
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(sfxVolume * 100)}
                  onChange={(e) => handleVolumeChange(Number(e.target.value) / 100)}
                  className="w-32 accent-cyan-400 cursor-pointer"
                  aria-label="SFX 볼륨"
                />
                <span className="w-10 text-right tabular-nums text-slate-200">{Math.round(sfxVolume * 100)}%</span>
              </label>
              <button
                onClick={handleToggleShake}
                className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer transition-colors ${
                  shakeOn
                    ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-300'
                    : 'bg-slate-800 border-slate-600 text-slate-400'
                }`}
              >
                화면 흔들림 {shakeOn ? 'ON' : 'OFF'}
              </button>
            </div>
            {/* Optimization (2.1): effect quality — high 240 / medium 120
                (default) / low 50 particles. Applies immediately and is
                saved with the other settings. */}
            <div className="flex items-center gap-3 mb-6">
              <span className="text-sm text-slate-300">이펙트 품질</span>
              {(
                [
                  { id: 'high', label: '높음' },
                  { id: 'medium', label: '보통' },
                  { id: 'low', label: '낮음' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  onClick={() => handleEffectQuality(opt.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer transition-colors ${
                    effectQuality === opt.id
                      ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-300'
                      : 'bg-slate-800 border-slate-600 text-slate-400'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
              {engineRef.current?.particleSystem.autoDegraded && (
                <span className="text-xs text-amber-300">프레임 저하로 자동 절전 중</span>
              )}
            </div>
            <div className="flex gap-4">
              <button
                onClick={handleTogglePause}
                className="px-6 py-2.5 rounded-full bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold uppercase cursor-pointer"
              >
                Resume
              </button>
              <button
                onClick={handleRestart}
                className="px-6 py-2.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold cursor-pointer"
              >
                Restart (R)
              </button>
              <button
                onClick={handleReturnToTitle}
                className="px-6 py-2.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold cursor-pointer"
              >
                Return to Title
              </button>
            </div>
          </div>
        )}

        {/* Stage Clear Modal (Campaign Progression) */}
        {gameStatus === 'stage_clear' && engineRef.current && (
          <StageClearModal
            stageNum={engineRef.current.currentStage}
            stats={engineRef.current.stats}
            runActive={!!engineRef.current.campaignRun && !engineRef.current.campaignRun.broken}
            onNextStage={handleNextStage}
            onRestartCampaign={handleRestartCampaign}
            onReturnToTitle={handleReturnToTitle}
          />
        )}

        {/* Game Over Modal (Victory / Defeat) */}
        {(gameStatus === 'victory' || gameStatus === 'defeat') && engineRef.current && (
          <GameOverModal
            status={gameStatus}
            stats={engineRef.current.stats}
            rank={engineRef.current.mode === 'royale' ? engineRef.current.royaleRank : null}
            defeatCause={engineRef.current.defeatCause}
            rematchVotes={engineRef.current.rematchVotes}
            isOnline={engineRef.current.isOnline}
            arcade={engineRef.current.mode === 'arcade' ? engineRef.current.arcadeResult : null}
            onRestart={handleRestart}
            onReturnToTitle={handleReturnToTitle}
          />
        )}

      </div>

      {/* Mobile portrait v1: bottom strip below the stage (in-game only).
          The joystick band starts below it (stageBottom + 48 + 8). */}
      {portraitActive &&
        (gameStatus === 'playing' || gameStatus === 'paused' || gameStatus === 'slowmo') &&
        engineRef.current && <PortraitBottomStrip engine={engineRef.current} />}

      {/* Mobile portrait joystick controls: rendered OUTSIDE the scaled
          stage container, in the band below the stage (portrait: below
          the bottom strip), so the buttons stay full-size on a phone.
          Portrait only; landscape and desktop keep the keyboard +
          OnscreenControls above. */}
      {(gameStatus === 'playing' || gameStatus === 'paused' || gameStatus === 'slowmo') &&
        engineRef.current &&
        isPortrait &&
        stageBottom > 0 && (
          <MobileJoystickControls
            engine={engineRef.current}
            stageBottom={portraitActive ? stageBottom + 56 : stageBottom}
          />
        )}

      {/* QA SIM 패널 (풀스크린 오버레이, 스테이지 밖 루트 레벨) */}
      {qaOpen && engineRef.current && (
        <QASimPanel engine={engineRef.current} onClose={() => setQaOpen(false)} />
      )}
    </div>
  );
}
