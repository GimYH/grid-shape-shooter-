// v3.1 불변 테스트 — 측면 레인 vs 코어 레인 (TASK_V3_1_BALANCE.md §4.1).
// laneResolution: 코어 레인(0-based 2..6)에 1셀이라도 걸치면 'core',
// 순수 측면 3칸+면 'lock', 그 외(1~2칸 측면)는 'none'.
// GridBoard 실측: lockLargestClusterTileInColumn은 해당 열의 가장 큰
// 활성 클러스터 타일 1칸을 잠그고, 잠긴 타일은 클러스터에서 빠지며,
// 2.5초가 지나면 해제된다.
// Run: npx tsx src/tests/invariants/sideLaneVsCore.test.ts
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { laneResolution } from '../../config/balance';
import { GridBoard, GRID_COLS, GRID_ROWS } from '../../game/GridEngine';

function check(name: string, cond: boolean): void {
  if (!cond) throw new Error(`sideLaneVsCore: ${name}`);
}

export function run(): void {
  // 순수 판정 (0-based 열: 코어 2..6, 측면 0, 1, 7, 8).
  check('3 cells touching core lane [1,2] -> core', laneResolution(3, [1, 2]) === 'core');
  check('3 cells in core lane [2,3,4] -> core', laneResolution(3, [2, 3, 4]) === 'core');
  check('3 pure side cells [0,1] -> lock', laneResolution(3, [0, 1]) === 'lock');
  check('3 pure side cells [7,8] -> lock', laneResolution(3, [7, 8]) === 'lock');
  check('2 side cells [0] -> none', laneResolution(2, [0]) === 'none');
  check('1 side cell [8] -> none', laneResolution(1, [8]) === 'none');
  check('no cells -> none', laneResolution(0, []) === 'none');

  // GridBoard 실측 (시드 고정 보드).
  const board = new GridBoard('player', 12345);
  const biggest = [...board.clusters].sort((a, b) => b.tiles.length - a.tiles.length)[0];
  check('seeded board has a cluster', !!biggest && biggest.tiles.length > 0);
  const col = biggest.tiles[0].col;

  check('lockLargestClusterTileInColumn succeeds', board.lockLargestClusterTileInColumn(col, 2.5) === true);
  let locked: { col: number; row: number } | null = null;
  for (let r = 0; r < GRID_ROWS; r++) {
    for (let c = 0; c < GRID_COLS; c++) {
      if (board.sideLockRemainingAt(c, r) > 0) locked = { col: c, row: r };
    }
  }
  check('exactly one tile is side-locked', locked !== null && locked.col === col);
  check('locked tile reports isTileLocked', locked !== null && board.isTileLocked(locked.col, locked.row));
  check('locked tile stays locked at 2.4s', locked !== null && board.sideLockRemainingAt(locked.col, locked.row) > 2.4);

  board.updateClusters(false);
  check(
    'locked tile leaves every cluster',
    locked !== null && board.clusters.every((c) => !c.tiles.some((t) => t.col === locked!.col && t.row === locked!.row))
  );

  board.update(2.6);
  check('lock expires after 2.5s', locked !== null && !board.isTileLocked(locked.col, locked.row));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    run();
    console.log('sideLaneVsCore: all pass');
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
