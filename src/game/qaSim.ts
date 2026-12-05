// QA SIM (2026-12-05): AI vs AI 밸런스 시뮬레이션 — 순수 로직 모듈.
// v3.1: 7개 아키타입 전 조합(거울전 포함 28개 매치업 × 6판 = 168판)을
// 자동으로 돌리고 승률 지표를 모은다. 직군별 체력 130/105, 코어 320.
// 이 파일은 게임 엔진에 의존하지 않는다 (GameEngine.ts는 tsx 테스트에서
// 직접 import할 수 없어서, 스케줄·집계·저장 로직을 여기로 분리했다).

import type { ArchetypeId } from '../types/game';

export const QA_ARCHETYPES: ArchetypeId[] = [
  'lancer',
  'wave',
  'sniper',
  'painter',
  'transporter',
  'speedster',
  'monochrome',
];

// localStorage 키: 판별 결과가 쌓인다. 새로고침 후에도 이어볼 수 있다.
export const QA_STORAGE_KEY = 'gss_qa_results_v1';
// 조합당 판수, 무승부 판정 게임 시간(초), 전체 판수.
export const QA_GAMES_PER_MATCHUP = 6;
export const QA_DRAW_SEC = 180;
export const QA_TOTAL_GAMES = 168;
// 배속 선택지. rAF 1프레임당 update()를 이 횟수만큼 스텝한다.
export const QA_SPEEDS = [1, 2, 4] as const;
export type QaSpeed = (typeof QA_SPEEDS)[number];

export type QaWinner = 'p1' | 'p2' | 'draw';
export type QaEndCause = 'KO' | 'CORE DESTROYED' | 'DRAW';

export interface QaScheduledGame {
  matchupIndex: number; // 0..27 (QA_ARCHETYPES 순서의 조합)
  gameIndex: number; // 0..4 (조합 안에서의 판 번호)
  p1: ArchetypeId;
  p2: ArchetypeId;
}

export interface QaMatchResult {
  matchupIndex: number;
  gameIndex: number;
  p1: ArchetypeId;
  p2: ArchetypeId;
  winner: QaWinner;
  winnerArch: ArchetypeId | null; // 무승부면 null
  cause: QaEndCause;
  durationSec: number; // 게임 시간(초)
  p1Damage: number; // P1이 가한 데미지(투사체만, 수축 존 피해 제외)
  p2Damage: number; // P2가 가한 데미지(투사체만, 수축 존 피해 제외)
  p1MaxCombo: number;
  p2MaxCombo: number;
  // v3.1 확장 지표 (선택 필드 — 구 저장 결과와 호환).
  maxSingleHitPlayer?: number; // 캐릭터 대상 단발 최대 피해
  maxSingleHitCore?: number; // 코어 대상 단발 최대 피해
  shieldGained?: number; // 양쪽 흡수 실드 합계
  launches?: number; // 양쪽 발사 합계
  coreCollapsed?: boolean; // 어느 한쪽 코어라도 붕괴됐는지
  endedAt: string; // ISO
}

export interface QaRunState {
  schedule: QaScheduledGame[];
  results: QaMatchResult[];
  startedAt: string; // ISO
  finishedAt: string | null; // ISO
}

// --- 스케줄 ---------------------------------------------------------------

// 28개 매치업: 거울전 7개 + 쌍 21개. 조합당 6판, 사이드 교대
// (1·3·5판은 A가 P1, 2·4·6판은 B가 P1)로 잔여 사이드 비대칭을 상쇄한다.
export function buildQaSchedule(gamesPerMatchup: number = QA_GAMES_PER_MATCHUP): QaScheduledGame[] {
  const schedule: QaScheduledGame[] = [];
  let matchupIndex = 0;
  for (let i = 0; i < QA_ARCHETYPES.length; i++) {
    for (let j = i; j < QA_ARCHETYPES.length; j++) {
      const a = QA_ARCHETYPES[i];
      const b = QA_ARCHETYPES[j];
      for (let g = 0; g < gamesPerMatchup; g++) {
        // 짝수 판(0, 2, 4)은 A가 P1, 홀수 판(1, 3, 5)은 B가 P1.
        const p1 = g % 2 === 0 ? a : b;
        const p2 = g % 2 === 0 ? b : a;
        schedule.push({ matchupIndex, gameIndex: g, p1, p2 });
      }
      matchupIndex++;
    }
  }
  return schedule;
}

// 매치업의 두 아키타입 (스케줄 순서 기준).
export function qaMatchupPair(matchupIndex: number): [ArchetypeId, ArchetypeId] {
  let idx = 0;
  for (let i = 0; i < QA_ARCHETYPES.length; i++) {
    for (let j = i; j < QA_ARCHETYPES.length; j++) {
      if (idx === matchupIndex) return [QA_ARCHETYPES[i], QA_ARCHETYPES[j]];
      idx++;
    }
  }
  throw new Error(`QA matchup out of range: ${matchupIndex}`);
}

// rAF 1프레임당 update() 스텝 수 = 배속 그 자체.
export function qaStepsPerFrame(speed: QaSpeed): number {
  return speed;
}

// --- 집계 -----------------------------------------------------------------

// 7x7 승률 매트릭스: cell[row][col] = row 아키타입이 col 아키타입을 상대로
// 거둔 전적. 대각선(거울전)은 P1 사이드의 승률 — 사이드 비대칭 지표다.
export interface QaMatrixCell {
  wins: number;
  games: number;
}

export function qaMatrix(results: QaMatchResult[]): Record<ArchetypeId, Record<ArchetypeId, QaMatrixCell>> {
  const matrix = {} as Record<ArchetypeId, Record<ArchetypeId, QaMatrixCell>>;
  for (const r of QA_ARCHETYPES) {
    matrix[r] = {} as Record<ArchetypeId, QaMatrixCell>;
    for (const c of QA_ARCHETYPES) matrix[r][c] = { wins: 0, games: 0 };
  }
  for (const res of results) {
    if (res.p1 === res.p2) {
      // 거울전: P1 사이드의 승수를 센다.
      const cell = matrix[res.p1][res.p2];
      cell.games++;
      if (res.winner === 'p1') cell.wins++;
      continue;
    }
    const rowCell = matrix[res.p1][res.p2];
    const colCell = matrix[res.p2][res.p1];
    rowCell.games++;
    colCell.games++;
    if (res.winnerArch === res.p1) rowCell.wins++;
    if (res.winnerArch === res.p2) colCell.wins++;
  }
  return matrix;
}

export interface QaWinRate {
  wins: number;
  games: number;
  rate: number | null; // games가 0이면 null
}

// 아키타입별 전체 승률. 거울전은 제외한다 — 거울전 승자는 어차피 자기
// 자신이라 모든 아키타입의 승률을 14%포인트가량 부풀리기 때문이다.
export function qaWinRates(results: QaMatchResult[]): Record<ArchetypeId, QaWinRate> {
  const rates = {} as Record<ArchetypeId, QaWinRate>;
  for (const a of QA_ARCHETYPES) rates[a] = { wins: 0, games: 0, rate: null };
  for (const res of results) {
    if (res.p1 === res.p2) continue;
    rates[res.p1].games++;
    rates[res.p2].games++;
    if (res.winnerArch === res.p1) rates[res.p1].wins++;
    if (res.winnerArch === res.p2) rates[res.p2].wins++;
  }
  for (const a of QA_ARCHETYPES) {
    const r = rates[a];
    r.rate = r.games > 0 ? r.wins / r.games : null;
  }
  return rates;
}

// 승률 65% 초과 또는 35% 미만 아키타입. 표본이 작을 때(기본 10판 미만)
// 오신호를 내지 않도록 최소 판수를 둔다.
export function qaFlaggedArchetypes(
  winRates: Record<ArchetypeId, QaWinRate>,
  minGames: number = 10
): { arch: ArchetypeId; rate: number; direction: 'high' | 'low' }[] {
  const flagged: { arch: ArchetypeId; rate: number; direction: 'high' | 'low' }[] = [];
  for (const a of QA_ARCHETYPES) {
    const r = winRates[a];
    if (r.rate === null || r.games < minGames) continue;
    if (r.rate > 0.65) flagged.push({ arch: a, rate: r.rate, direction: 'high' });
    else if (r.rate < 0.35) flagged.push({ arch: a, rate: r.rate, direction: 'low' });
  }
  return flagged;
}

export interface QaMatchupStats {
  games: number;
  avgDurationSec: number | null;
  avgDamage: number | null; // 판당 양쪽 평균 가한 데미지
  koShare: number | null;
  coreShare: number | null;
  drawShare: number | null;
}

export function qaMatchupStats(results: QaMatchResult[], matchupIndex: number): QaMatchupStats {
  const rows = results.filter((r) => r.matchupIndex === matchupIndex);
  if (rows.length === 0) {
    return { games: 0, avgDurationSec: null, avgDamage: null, koShare: null, coreShare: null, drawShare: null };
  }
  const avgDurationSec = rows.reduce((s, r) => s + r.durationSec, 0) / rows.length;
  const avgDamage = rows.reduce((s, r) => s + (r.p1Damage + r.p2Damage) / 2, 0) / rows.length;
  const ko = rows.filter((r) => r.cause === 'KO').length;
  const core = rows.filter((r) => r.cause === 'CORE DESTROYED').length;
  const draw = rows.filter((r) => r.cause === 'DRAW').length;
  return {
    games: rows.length,
    avgDurationSec,
    avgDamage,
    koShare: ko / rows.length,
    coreShare: core / rows.length,
    drawShare: draw / rows.length,
  };
}

// v3.1 확장 지표: 전 판 집계. 구 저장 결과(확장 필드 없음)는 0으로 취급한다.
export interface QaExtendedStats {
  games: number;
  maxSingleHitPlayer: number; // 캐릭터 대상 단발 최대 피해 (전 판)
  maxSingleHitCore: number; // 코어 대상 단발 최대 피해 (전 판)
  coreCollapseRate: number | null; // 코어 붕괴 판 비율
  avgShieldGained: number | null; // 판당 평균 흡수 실드
  avgLaunchesPerMatch: number | null; // 판당 평균 발사 수
}

export function qaExtendedStats(results: QaMatchResult[]): QaExtendedStats {
  if (results.length === 0) {
    return {
      games: 0,
      maxSingleHitPlayer: 0,
      maxSingleHitCore: 0,
      coreCollapseRate: null,
      avgShieldGained: null,
      avgLaunchesPerMatch: null,
    };
  }
  const maxSingleHitPlayer = Math.max(0, ...results.map((r) => r.maxSingleHitPlayer ?? 0));
  const maxSingleHitCore = Math.max(0, ...results.map((r) => r.maxSingleHitCore ?? 0));
  const coreCollapseRate = results.filter((r) => r.coreCollapsed).length / results.length;
  const avgShieldGained = results.reduce((s, r) => s + (r.shieldGained ?? 0), 0) / results.length;
  const avgLaunchesPerMatch = results.reduce((s, r) => s + (r.launches ?? 0), 0) / results.length;
  return {
    games: results.length,
    maxSingleHitPlayer,
    maxSingleHitCore,
    coreCollapseRate,
    avgShieldGained,
    avgLaunchesPerMatch,
  };
}

// --- 저장 -----------------------------------------------------------------

export function loadQaRun(): QaRunState | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(QA_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as QaRunState;
    if (!parsed || !Array.isArray(parsed.schedule) || !Array.isArray(parsed.results)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveQaRun(state: QaRunState): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(QA_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 저장 공간 부족 등은 조용히 무시 — 실행 중 결과는 메모리에 있다.
  }
}

export function clearQaRun(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(QA_STORAGE_KEY);
  } catch {
    // 무시
  }
}

// --- 표시 -----------------------------------------------------------------

export function formatQaDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function formatQaPercent(rate: number | null): string {
  return rate === null ? '—' : `${Math.round(rate * 100)}%`;
}
