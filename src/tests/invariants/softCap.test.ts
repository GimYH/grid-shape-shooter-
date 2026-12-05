// v3.1 불변 테스트 — 소프트 캡 (TASK_V3_1_BALANCE.md §4.1).
// Run: npx tsx src/tests/invariants/softCap.test.ts
// (gate: npx tsx src/tests/invariants/run.ts)
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { applyCoreSoftCap, applyPlayerSoftCap, applySoftCap } from '../../config/balance';

function check(name: string, cond: boolean): void {
  if (!cond) throw new Error(`softCap: ${name}`);
}

export function run(): void {
  // 기본 유틸: 임계값 이하는 그대로, 초과분은 50%만 반영, 상한에서 멈춤.
  check('raw 20 under threshold passes through', applySoftCap(20, 26, 42) === 20);
  check('raw 26 at threshold passes through', applySoftCap(26, 26, 42) === 26);
  check('raw 36 -> 26 + (36-26)*0.5 = 31', applySoftCap(36, 26, 42) === 31);
  check('raw 80 caps at 42', applySoftCap(80, 26, 42) === 42);

  // 캐릭터 피격 소프트 캡 (26/42).
  check('player 20 -> 20', applyPlayerSoftCap(20) === 20);
  check('player 36 -> 31', applyPlayerSoftCap(36) === 31);
  check('player 80 -> 42 (hard cap)', applyPlayerSoftCap(80) === 42);

  // 코어 피격 소프트 캡 (50/70; 90초+ 2배 시 100/140).
  check('core 40 -> 40', applyCoreSoftCap(40, false) === 40);
  check('core 60 -> 50 + 10*0.5 = 55', applyCoreSoftCap(60, false) === 55);
  check('core 100 -> 70 (hard cap)', applyCoreSoftCap(100, false) === 70);
  check('core 100 doubled -> 100 (threshold)', applyCoreSoftCap(100, true) === 100);
  check('core 120 doubled -> 100 + 20*0.5 = 110', applyCoreSoftCap(120, true) === 110);
  check('core 200 doubled -> 140 (doubled hard cap)', applyCoreSoftCap(200, true) === 140);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    run();
    console.log('softCap: all pass');
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
