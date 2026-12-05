import { ArchetypeConfig, ArchetypeId } from '../types/game';
import { ARCHETYPE_CONFIG, COMBAT_CONFIG, DAMAGE_CONFIG } from '../config/balance';

// v3.1 밸런스 패치 (2026-12-05): 아키타입 수치의 단일 출처는
// src/config/balance.ts다. 아래 상수는 그 값을 그대로 재노출할 뿐,
// 여기서 수치를 직접 바꾸지 않는다. (쿨다운은 아래 ARCHETYPES의
// skillCooldown 필드가 단일 출처 — 값은 ARCHETYPE_CONFIG에서 온다.)
// 제거된 예외 조항: 모노크롬 자해·내부 실드 쿨·디스카드 소모·적색 0개
// 분기·청색 경감, 스나이퍼 3칸+ 추가 10%, 트랜스포터·스피드스터 시간제한
// 버프, 페인터 10% 랜덤 통일.

export const DEFAULT_PLAYER_HP = COMBAT_CONFIG.basePlayerHp;
export const DEFAULT_CORE_HP = COMBAT_CONFIG.baseCoreHp;
export const FRONTLINE_DMG_MULT = DAMAGE_CONFIG.frontlineDamageMult;
export const FRONTLINE_SPEED_MULT = DAMAGE_CONFIG.frontlineSpeedMult;
export const MONOCHROME_RED_DMG_MULT = ARCHETYPE_CONFIG.monochrome.redDamageMult;
export const MONOCHROME_OVERDRIVE_MULT = ARCHETYPE_CONFIG.monochrome.overdriveDamageMult;
export const SNIPER_CORE_DMG_MULT = ARCHETYPE_CONFIG.sniper.quickShotCoreMult;
export const CLASH_ADVANTAGE_MULT = DAMAGE_CONFIG.clashAdvantageDamage;
export const CLASH_DISADVANTAGE_MULT = DAMAGE_CONFIG.clashDisadvantageDamage;
export const OVERCHARGE_SPEED_MULT = DAMAGE_CONFIG.clashWinSpeedMult;
export const PAINTER_BIG_SPEED_MULT = ARCHETYPE_CONFIG.painter.heavyClusterSpeedMult;
export const SPEEDSTER_MOVE_SPEED = ARCHETYPE_CONFIG.speedster.moveSpeed;
export const SPEEDSTER_DASH_COOLDOWN = ARCHETYPE_CONFIG.speedster.dashCooldownSec;

export const LANCER_SPEAR_SPEED_MULT = ARCHETYPE_CONFIG.lancer.spearSpeedMult;
export const SPEAR_SPEED_MULT = 1.8; // 스피어 기본 배율 (랜서 외)
export const MONOCHROME_SHIELD_MAX = ARCHETYPE_CONFIG.monochrome.shieldCap;
// v3.1: 모노크롬 흡수는 디스카드 미소모, 실드 +3 (상한 18), 리필 0.75초,
// 흡수 후딜 0.40초. 내부 실드 쿨다운·긴급 흡수 분기는 삭제됐다.
export const MONOCHROME_ABSORB_GAIN = ARCHETYPE_CONFIG.monochrome.absorbShieldGain;
export const MONOCHROME_ABSORB_REFILL_SEC = ARCHETYPE_CONFIG.monochrome.absorbRefillSec;
export const MONOCHROME_ABSORB_COOLDOWN_SEC = ARCHETYPE_CONFIG.monochrome.absorbCooldownSec;
export const WAVE_WALL_CELL_HP_BONUS = ARCHETYPE_CONFIG.wave.wallBonusCellHp;
// v3.1: 트랜스포터 스왑 보너스는 시간제한 없이 다음 발사 1회 탄속 +15%.
// 구 시간제한 데미지 보너스(1.5초·4칸+·+15% 데미지)는 삭제됐다.
export const TRANSPORTER_SWAP_SPEED_MULT = ARCHETYPE_CONFIG.transporter.postSwapNextLaunchSpeedMult;

export const ARCHETYPES: Record<ArchetypeId, ArchetypeConfig> = {
  lancer: {
    id: 'lancer',
    name: 'Lancer',
    nameKo: '랜서',
    title: '세로 특화 관통형',
    color: '#FF3366',
    accentHex: '#FF3366',
    badge: 'SPEAR',
    stats: { firepower: 4, mobility: 3, defense: 2 },
    skillName: '크림슨 랜스 (Crimson Lance)',
    skillCooldown: ARCHETYPE_CONFIG.lancer.skillCooldownSec,
    passiveDesc: '세로 스피어 탄속 ×1.65, 셀 내구도 +1',
    skillDesc: '현재 열 활성 타일 최대 3칸 적색 변환',
  },
  wave: {
    id: 'wave',
    name: 'Wave',
    nameKo: '웨이브',
    title: '가로 특화 장벽형',
    color: '#33CCFF',
    accentHex: '#33CCFF',
    badge: 'SHIELD',
    stats: { firepower: 3, mobility: 2, defense: 5 },
    skillName: '타이드 서지 (Tide Surge)',
    skillCooldown: ARCHETYPE_CONFIG.wave.skillCooldownSec,
    passiveDesc: '가로 월 셀 내구도 +1, 탄속 ×0.85',
    skillDesc: '현재 행 빈칸 최대 5칸 청색 즉시 리필',
  },
  sniper: {
    id: 'sniper',
    name: 'Sniper',
    nameKo: '스나이퍼',
    title: '1칸 속공 견제형',
    color: '#00FFAA',
    accentHex: '#00FFAA',
    badge: 'RAPID',
    stats: { firepower: 4, mobility: 3, defense: 2 },
    skillName: '피어싱 빔 (Piercing Beam)',
    skillCooldown: ARCHETYPE_CONFIG.sniper.skillCooldownSec,
    passiveDesc: '1~2칸 퀵샷 가능(딜 5/9, 코어 50%, 콤보 타이머 유지)',
    skillDesc: '0.20초 예고 후 직선 관통 빔(데미지 28, 콤보 +2)',
  },
  painter: {
    id: 'painter',
    name: 'Painter',
    nameKo: '페인터',
    title: '색상 조작 합체형',
    color: '#FF8800',
    accentHex: '#FF8800',
    badge: 'COLOR',
    stats: { firepower: 3, mobility: 2, defense: 3 },
    skillName: '크로마 인퓨전 (Chroma Infusion)',
    skillCooldown: ARCHETYPE_CONFIG.painter.skillCooldownSec,
    passiveDesc: '5칸+ 클러스터 발사 시 탄속 ×0.82',
    skillDesc: '발밑 색으로 십자 5칸(중앙 + 상하좌우) 변환',
  },
  transporter: {
    id: 'transporter',
    name: 'Transporter',
    nameKo: '트랜스포터',
    title: '타일 스왑 전술형',
    color: '#B57EDC',
    accentHex: '#B57EDC',
    badge: 'SWAP',
    stats: { firepower: 2, mobility: 5, defense: 2 },
    skillName: '퀀텀 스왑 (Quantum Swap)',
    skillCooldown: ARCHETYPE_CONFIG.transporter.skillCooldownSec,
    passiveDesc: '스왑 후 다음 발사 1회 탄속 +15%(보라색 링 표시)',
    skillDesc: '1회 눌러 발밑 타일 색상을 포획하고, 다른 타일에서 눌러 맞바꿈',
  },
  speedster: {
    id: 'speedster',
    name: 'Speedster',
    nameKo: '스피드스터',
    title: '가속 난사 기동형',
    color: '#FFCC00',
    accentHex: '#FFCC00',
    badge: 'SPEED',
    stats: { firepower: 3, mobility: 5, defense: 1 },
    skillName: '블링크 차지 (Blink Charge)',
    skillCooldown: ARCHETYPE_CONFIG.speedster.skillCooldownSec,
    passiveDesc: '이동속도 480, 대시 쿨다운 1.0초',
    skillDesc: '입력 방향으로 120px 점멸 + 착지·인접 2칸 황색 변환',
  },
  monochrome: {
    id: 'monochrome',
    name: 'Monochrome',
    nameKo: '모노크롬',
    title: '적색 광전사 특화',
    color: '#FF0033',
    accentHex: '#FF0033',
    badge: 'BERSERK',
    stats: { firepower: 5, mobility: 2, defense: 3 },
    skillName: '블러드 오버드라이브 (Blood Overdrive)',
    skillCooldown: ARCHETYPE_CONFIG.monochrome.skillCooldownSec,
    passiveDesc: '적색만 발사(적색 딜 +20%, 리필 적색 가중치 ×1.30). 청·황 흡수(실드 +3, 상한 18, 후딜 0.40초)',
    skillDesc: '활성 타일 3칸 적색 변환 + 3.0초간 적색 발사 데미지 ×1.25',
  },
};

export const ARCHETYPE_LIST: ArchetypeConfig[] = Object.values(ARCHETYPES);
