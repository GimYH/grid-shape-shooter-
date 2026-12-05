// v3.1 밸런스 단일 출처 (2026-12-05).
// 모든 밸런스 수치는 여기에만 정의한다. 전투 로직·AI·보스·UI 설명 문구는
// 이 상수를 참조한다 (archetypes.ts는 여기서 값을 가져와 재노출한다).
// 원본: v3-1-balance-config.md (네린이 준 그대로 옮김).

export const COMBAT_CONFIG = {
  basePlayerHp: 130,
  glassCannonHp: 105, // sniper, speedster
  baseCoreHp: 320,
  baseMoveSpeed: 420,
  baseProjectileSpeed: 560,
  tileRefillSec: 1.3,
  dashCooldownSec: 1.6,
  dashInvulnSec: 0.16,
  discardMaxStacks: 3,
  discardRechargeSec: 1.2,
  discardRefillSec: 0.45,
  hitInvulnSec: 0.18,
  hitstopSec: 0.03,
  maxDeltaSec: 0.05,
} as const;

export const DAMAGE_CONFIG = {
  // 1~2칸은 스나이퍼 퀵샷 전용, 3칸+ 전 직업 공용
  clusterBaseDamage: {
    1: 5,
    2: 9,
    3: 12,
    4: 16,
    5: 20,
    6: 23,
    7: 25,
    8: 27, // 8칸 이상 기본값 고정 (셀 내구도만 증가)
  } as Record<number, number>,
  frontlineDamageMult: 1.2,
  frontlineSpeedMult: 1.15,
  comboWindowSec: 4.0,
  comboStepBonus: 0.06,
  comboMaxStacks: 10, // 최대 x1.60
  clashAdvantageDamage: 2.0,
  clashDisadvantageDamage: 0.5,
  clashWinSpeedMult: 1.35,
  clashWinCooldownRefundSec: 1.0,
  sideLaneLockSec: 2.5,
  softCap: {
    playerThreshold: 26,
    playerHardCap: 42,
    coreThreshold: 50,
    coreHardCap: 70,
    excessEfficiency: 0.5,
  },
} as const;

export const ARCHETYPE_CONFIG = {
  lancer: {
    hp: 130,
    moveSpeed: 420,
    dashCooldownSec: 1.6,
    skillCooldownSec: 4.5,
    spearSpeedMult: 1.65,
    spearBonusCellHp: 1,
    skillConvertMaxTiles: 3,
  },
  wave: {
    hp: 130,
    moveSpeed: 420,
    dashCooldownSec: 1.6,
    skillCooldownSec: 5.0,
    wallSpeedMult: 0.85,
    wallBonusCellHp: 1,
    skillRefillMaxTiles: 5,
  },
  sniper: {
    hp: 105,
    moveSpeed: 420,
    dashCooldownSec: 1.6,
    skillCooldownSec: 4.0,
    quickShotCoreMult: 0.5, // 1~2칸 코어 딜 50%, 콤보 타이머 유지(증가 X)
    beamTelegraphSec: 0.2,
    beamDamage: 28,
    beamComboBonus: 2,
  },
  painter: {
    hp: 130,
    moveSpeed: 420,
    dashCooldownSec: 1.6,
    skillCooldownSec: 5.8,
    heavyClusterThreshold: 5,
    heavyClusterSpeedMult: 0.82,
    skillCrossRadius: 1, // 십자 5칸 (중앙 + 상하좌우)
  },
  transporter: {
    hp: 130,
    moveSpeed: 420,
    dashCooldownSec: 1.6,
    skillCooldownSec: 2.0,
    postSwapNextLaunchSpeedMult: 1.15, // 타이머 없이 다음 발사 1회 소비
  },
  speedster: {
    hp: 105,
    moveSpeed: 480,
    dashCooldownSec: 1.0,
    skillCooldownSec: 3.2,
    blinkDistancePx: 120,
    blinkConvertExtraAdjacent: 1, // 착지 칸 + 인접 1칸 황색 변환
  },
  monochrome: {
    hp: 130,
    moveSpeed: 420,
    dashCooldownSec: 1.6,
    skillCooldownSec: 4.5,
    redDamageMult: 1.2,
    redRefillWeight: 1.3,
    absorbCooldownSec: 0.4,
    absorbRefillSec: 0.75,
    absorbShieldGain: 3,
    shieldCap: 18,
    overdriveConvertTiles: 3,
    overdriveDurationSec: 3.0,
    overdriveDamageMult: 1.25,
  },
} as const;

// v3.1 소프트 캡: 임계값 이하는 그대로, 초과분은 excessEfficiency(0.5)
// 비율로만 반영하고 hardCap에서 멈춘다. 구 하드 캡(캐릭터 30 / 코어 55)
// 을 대체한다.
export function applySoftCap(raw: number, threshold: number, hardCap: number): number {
  if (raw <= threshold) return raw;
  return Math.min(hardCap, threshold + (raw - threshold) * DAMAGE_CONFIG.softCap.excessEfficiency);
}

// v3.1 캐릭터 피격 소프트 캡 (threshold 26 / hardCap 42).
export function applyPlayerSoftCap(raw: number): number {
  return applySoftCap(raw, DAMAGE_CONFIG.softCap.playerThreshold, DAMAGE_CONFIG.softCap.playerHardCap);
}

// v3.1 후방 코어 피격 소프트 캡 (threshold 50 / hardCap 70).
// 90초 수축 2배 구간에서는 임계값·상한이 2배(100 / 140)가 된다.
export function applyCoreSoftCap(raw: number, shrinkDoubled: boolean): number {
  const t = DAMAGE_CONFIG.softCap.coreThreshold * (shrinkDoubled ? 2 : 1);
  const cap = DAMAGE_CONFIG.softCap.coreHardCap * (shrinkDoubled ? 2 : 1);
  return applySoftCap(raw, t, cap);
}

// v3.1 측면 레인 vs 코어 레인 배타 판정. cols는 투사체의 생존 셀 열
// (0-based). 코어 레인은 0-based 2..6 (1-indexed 3~7열), 측면 레인은
// 0, 1, 7, 8 (1-indexed 1~2, 8~9열)이다.
//   'core': 코어 레인에 1셀이라도 걸쳤다 — 코어 피격만 처리하고 측면
//     효과를 중복 발동하지 않는다.
//   'lock': 순수 측면 레인만 통과한 3칸+ 투사체 — 해당 열의 가장 큰
//     활성 클러스터 타일 1칸을 sideLaneLockSec 동안 잠근다.
//   'none': 그 외 (1~2칸 측면 통과 등 — 아무 효과 없음).
export type LaneResolution = 'core' | 'lock' | 'none';

export function laneResolution(cellCount: number, cols: number[]): LaneResolution {
  if (cols.length === 0) return 'none';
  if (cols.some((c) => c >= 2 && c <= 6)) return 'core';
  if (cellCount >= 3) return 'lock';
  return 'none';
}
