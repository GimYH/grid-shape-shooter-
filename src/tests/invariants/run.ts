// v3.1 불변 테스트 러너 (TASK_V3_1_BALANCE.md §4).
// Run: npx tsx src/tests/invariants/run.ts
// (package.json "gate"가 이 파일을 돌린다.)
// 각 테스트는 run()을 export하고, 직접 실행 시에만 스스로 돈다
// (import 시 process.exit이 되면 안 되므로).
import { run as runSoftCap } from './softCap.test';
import { run as runClashCounter } from './clashCounter.test';
import { run as runJustDodgeLimit } from './justDodgeLimit.test';
import { run as runMonochromeAbsorb } from './monochromeAbsorb.test';
import { run as runSideLaneVsCore } from './sideLaneVsCore.test';

const suites: [string, () => void][] = [
  ['softCap', runSoftCap],
  ['clashCounter', runClashCounter],
  ['justDodgeLimit', runJustDodgeLimit],
  ['monochromeAbsorb', runMonochromeAbsorb],
  ['sideLaneVsCore', runSideLaneVsCore],
];

let failed = 0;
for (const [name, run] of suites) {
  try {
    run();
    console.log(`PASS ${name}`);
  } catch (e) {
    failed++;
    console.error(`FAIL ${name}: ${e instanceof Error ? e.message : e}`);
  }
}

console.log(`\nInvariants: ${suites.length - failed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
