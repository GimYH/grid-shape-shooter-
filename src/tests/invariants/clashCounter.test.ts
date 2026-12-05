// v3.1 불변 테스트 — 중립 충돌 상성 카운터 (TASK_V3_1_BALANCE.md §4.1).
// 청색 3칸(셀 HP 1)이 랜서 적색 스피어 3칸(셀 HP 2)과 겹치면:
// 청색은 1 x 2.0 = 2를 줘 적색 셀을 파괴하고, 적색은 1 x 0.5 = 0.5를
// 줘 청색 셀은 HP 0.5로 생존한다. 승리 측(청색)은 onClashWin 'player'
// + 3칸 오버차지를 얻는다. 모노크롬 예외·1.5배 경감은 삭제됐다.
// Run: npx tsx src/tests/invariants/clashCounter.test.ts
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { ParticleSystem } from '../../game/ParticleSystem';
import { ProjectileManager } from '../../game/ProjectileManager';
import type { ShapeProjectile } from '../../types/game';

function check(name: string, cond: boolean): void {
  if (!cond) throw new Error(`clashCounter: ${name}`);
}

function makeProj(owner: 'player' | 'enemy', color: 'blue' | 'red', cellHp: number): ShapeProjectile {
  return {
    id: `${owner}-${color}`,
    owner,
    color,
    shapeType: 'standard',
    archetypeId: owner === 'enemy' ? 'lancer' : undefined,
    x: 100,
    y: 100,
    vx: 0,
    vy: owner === 'player' ? -100 : 100,
    cellWidth: 30,
    cellHeight: 30,
    cells: [0, 1, 2].map((relCol) => ({ relCol, relRow: 0, hp: cellHp, maxHp: cellHp, destroyed: false })),
    damagePerCell: 4,
    speedMultiplier: 1,
    glowColor: color === 'blue' ? '#33CCFF' : '#FF3366',
    trailTimer: 0,
    overchargeTriggered: false,
  };
}

export function run(): void {
  const mgr = new ProjectileManager();
  const ps = new ParticleSystem();
  const blue = makeProj('player', 'blue', 1);
  const redSpear = makeProj('enemy', 'red', 2);
  mgr.projectiles.push(blue, redSpear);

  const wins: { owner: string; cells?: number }[] = [];
  mgr.onClashWin = (winnerOwner, winnerCells) => {
    wins.push({ owner: winnerOwner, cells: winnerCells });
  };

  // dt 0: 위치는 그대로, 충돌 판정만 돈다.
  mgr.update(0, ps, 0, 0);

  check('red spear cells all destroyed (1 x 2.0 = 2 damage vs HP 2)', redSpear.cells.every((c) => c.destroyed));
  check('blue cells survive at HP 0.5 (1 x 0.5 incoming)', blue.cells.every((c) => !c.destroyed && Math.abs(c.hp - 0.5) < 1e-9));
  check('onClashWin fires once for player with 3 cells', wins.length === 1 && wins[0].owner === 'player' && wins[0].cells === 3);
  check('winner accelerates x1.35 (overcharge)', Math.abs(blue.vy - -135) < 0.01);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    run();
    console.log('clashCounter: all pass');
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
