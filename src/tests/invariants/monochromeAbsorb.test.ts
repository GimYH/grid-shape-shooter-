// v3.1 불변 테스트 — 모노크롬 흡수 (TASK_V3_1_BALANCE.md §4.1).
// absorbShield(): 디스카드 스택을 소모하지 않고, 실드 +3 (상한 18),
// 흡수 후딜 0.40초. 후딜 중에는 0을 반환한다. 상한에 닿으면 얻는
// 실드는 남은 만큼만 (17 -> +1, 18 -> 0).
// Run: npx tsx src/tests/invariants/monochromeAbsorb.test.ts
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { PlayerCharacter } from '../../game/CharacterController';

function check(name: string, cond: boolean): void {
  if (!cond) throw new Error(`monochromeAbsorb: ${name}`);
}

export function run(): void {
  const pc = new PlayerCharacter(0, 0);
  pc.setArchetype('monochrome');
  pc.discardStacks = 1;
  pc.shield = 0;

  const gain = pc.absorbShield();
  check('first absorb gains +3 shield', gain === 3 && pc.shield === 3);
  check('no discard stack spent', pc.discardStacks === 1);
  check('post-absorb delay is 0.40s', pc.absorbCooldownRemaining === 0.4);

  check('absorb during the delay returns 0', pc.absorbShield() === 0);
  check('shield unchanged during the delay', pc.shield === 3);

  pc.absorbCooldownRemaining = 0;
  pc.shield = 17;
  check('absorb at shield 17 gains only +1 (cap 18)', pc.absorbShield() === 1 && pc.shield === 18);

  pc.absorbCooldownRemaining = 0;
  check('absorb at full shield gains 0', pc.absorbShield() === 0 && pc.shield === 18);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    run();
    console.log('monochromeAbsorb: all pass');
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
