// v3.1 불변 테스트 — 저스트 대시 대시당 1회 제한 (TASK_V3_1_BALANCE.md §4.1).
// 대시 중 tryJustDodge()는 첫 1회만 true (디스카드 +1, 스킬 쿨 -1.0s).
// 같은 대시에서 2·3회째는 false이고, 새 대시에서는 다시 1회 지급된다.
// 대시가 아니면 false.
// Run: npx tsx src/tests/invariants/justDodgeLimit.test.ts
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { PlayerCharacter } from '../../game/CharacterController';
import { ParticleSystem } from '../../game/ParticleSystem';

function check(name: string, cond: boolean): void {
  if (!cond) throw new Error(`justDodgeLimit: ${name}`);
}

export function run(): void {
  const ps = new ParticleSystem();

  // 대시가 아니면 false.
  const idle = new PlayerCharacter(0, 0);
  idle.setArchetype('speedster');
  check('no dash -> false', idle.tryJustDodge() === false);

  const pc = new PlayerCharacter(0, 0);
  pc.setArchetype('speedster');
  pc.skillCooldownRemaining = 5;
  pc.discardStacks = 1;

  check('dash starts', pc.performDash(ps) === true);
  check('first graze in a dash -> true', pc.tryJustDodge() === true);
  check('discard +1 (1 -> 2)', pc.discardStacks === 2);
  check('skill cooldown -1.0s (5 -> 4)', pc.skillCooldownRemaining === 4);
  check('second graze in the same dash -> false', pc.tryJustDodge() === false);
  check('discard unchanged after second graze', pc.discardStacks === 2);
  check('cooldown unchanged after second graze', pc.skillCooldownRemaining === 4);
  check('third graze in the same dash -> false', pc.tryJustDodge() === false);

  // 새 대시에서는 다시 1회.
  pc.dashCooldownRemaining = 0;
  check('second dash starts', pc.performDash(ps) === true);
  check('first graze in the new dash -> true', pc.tryJustDodge() === true);
  check('discard +1 again (2 -> 3)', pc.discardStacks === 3);
  check('cooldown -1.0s again (4 -> 3)', pc.skillCooldownRemaining === 3);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    run();
    console.log('justDodgeLimit: all pass');
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
