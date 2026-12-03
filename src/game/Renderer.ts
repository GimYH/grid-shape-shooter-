import { GridBoard, GRID_COLS, GRID_ROWS, COLOR_HEX } from './GridEngine';
import { PlayerCharacter } from './CharacterController';
import { AIController } from './AIController';
import { ProjectileManager } from './ProjectileManager';
import { ParticleSystem } from './ParticleSystem';
import { ARCHETYPES, ARCHETYPE_LIST, MONOCHROME_SHIELD_MAX, SPEEDSTER_FIRE_BUFF_SEC, TRANSPORTER_SWAP_BUFF_SEC } from './archetypes';
import { STAGES, SECTOR_THEMES } from './stages';
import { ArchetypeId, CoreState, ShrinkPhase, ShrinkRect, TileColor } from '../types/game';
import { ARCHETYPE_PORTRAITS } from '../assets/portraits';
import { ArcadeMeteor, ArcadeRenderState, MEGA_ORDER_SEC, weaknessOrderLabel } from './arcade';

// Boss skill cycle colors for the OMNI-OVERLORD core (7 skills: Crimson,
// Tide, Beam, Chroma, Overdrive, Quantum Rewrite, Phase Blink).
const BOSS_SKILL_COLORS = ['#FF0055', '#33CCFF', '#00FFAA', '#FF8800', '#FF0000', '#B57EDC', '#FFCC00'];

export class CanvasRenderer {
  public canvasWidth = 1920;
  public canvasHeight = 1080;

  // Mobile portrait layout (v1): the world shrinks to a 1080x1080
  // square. Y geometry is unchanged; only the X origins move (the
  // board is 1038 wide, so the origin becomes (1080-1038)/2 = 21).
  // Landscape keeps the original 1920x1080 constants exactly.
  public layout: 'landscape' | 'portrait' = 'landscape';

  // Board layout geometry (v2.2: 9x5, 110x56 cells, 6px gap)
  public cellW = 110;
  public cellH = 56;
  public gap = 6;

  // Board physical bounds (v2.2)
  public enemyOriginX = 0;
  public enemyOriginY = 80;

  public neutralZoneY = 404;
  public neutralZoneHeight = 232;

  public playerOriginX = 0;
  public playerOriginY = 656;

  // v2.3: current campaign stage (1..30). Set by GameEngine on battle
  // start; the background tints by sector, even stages and boss stages.
  public stageId: number = 1;

  // v2.2 Phase 2: rejection shake target (set by GameEngine.render each
  // frame; null when no tile is shaking).
  public rejectTile: { owner: 'player' | 'enemy'; col: number; row: number; until: number } | null = null;

  // v2.2 Phase 2: preloaded portraits for the cut-in overlay.
  private portraitImages = new Map<ArchetypeId, HTMLImageElement>();

  // Optimization (1.2): cached 32x32 radial-glow sprites, one per color.
  // Created lazily on first use and reused forever — this replaces the
  // per-particle ctx.shadowBlur that used to run in renderParticles.
  // (renderCutin's own shadowBlur is a cut-in effect, not a particle
  // loop, and is intentionally left alone.)
  private glowSprites = new Map<string, HTMLCanvasElement | null>();

  private glowSprite(color: string): HTMLCanvasElement | null {
    if (typeof document === 'undefined') return null;
    if (this.glowSprites.has(color)) return this.glowSprites.get(color)!;
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 32;
    const g = c.getContext('2d');
    if (!g) {
      this.glowSprites.set(color, null);
      return null;
    }
    const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, '#FFFFFF');
    grad.addColorStop(0.35, color);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 32, 32);
    this.glowSprites.set(color, c);
    return c;
  }

  constructor() {
    this.setLayout(1920, 1080, 'landscape');
    // Preload the cut-in portraits (data URLs; the first draw may miss
    // while they load, later cut-ins hit the cache).
    if (typeof window !== 'undefined') {
      for (const arch of ARCHETYPE_LIST) {
        const img = new Image();
        img.src = ARCHETYPE_PORTRAITS[arch.id];
        this.portraitImages.set(arch.id, img);
      }
    }
  }

  // Mobile portrait layout: switch the world size and re-derive the
  // board X origins from the new width. Y origins never change.
  public setLayout(width: number, height: number, layout: 'landscape' | 'portrait') {
    this.canvasWidth = width;
    this.canvasHeight = height;
    this.layout = layout;
    const totalGridW = GRID_COLS * this.cellW + (GRID_COLS - 1) * this.gap;
    this.enemyOriginX = Math.round((this.canvasWidth - totalGridW) / 2);
    this.playerOriginX = this.enemyOriginX;
  }

  public render(
    ctx: CanvasRenderingContext2D,
    playerBoard: GridBoard,
    enemyBoard: GridBoard,
    player: PlayerCharacter,
    enemy: AIController,
    player2: PlayerCharacter | null,
    projectileMgr: ProjectileManager,
    particleSystem: ParticleSystem,
    screenShake: number,
    gameTime: number,
    playerCore?: CoreState,
    enemyCore?: CoreState,
    shrinkRect?: ShrinkRect | null,
    shrinkRect2?: ShrinkRect | null,
    shrinkPhase?: ShrinkPhase,
    isRoyale?: boolean,
    portalWarnings?: { col: number; until: number }[],
    cutin?: { portrait: ArchetypeId; label: string; until: number; durationMs: number } | null,
    arcade?: ArcadeRenderState | null,
    // v3.0: sniper beam telegraphs — pending beams { owner, col, fireAt }.
    // Drawn as a red aim line for 0.35s before the beam fires.
    beamTelegraphs?: { owner: 'player' | 'enemy'; col: number; fireAt: number }[]
  ) {
    ctx.save();

    // Apply Screen Shake
    if (screenShake > 0) {
      const sx = (Math.random() - 0.5) * screenShake * 16;
      const sy = (Math.random() - 0.5) * screenShake * 16;
      ctx.translate(sx, sy);
    }

    // 1. Background
    this.renderBackground(ctx, gameTime);

    // 2. Neutral Clash Zone
    this.renderNeutralZone(ctx, gameTime);

    // 3. Enemy Grid — in royale the top board is a warp portal instead.
    // Arcade: mega boss / goal line / empty meteor sky take the top area.
    if (isRoyale) {
      this.renderPortal(ctx, gameTime);
    } else if (arcade) {
      if (arcade.mode === 'mega') {
        this.renderMegaBoss(ctx, arcade, gameTime);
      } else if (arcade.mode === 'rush') {
        this.renderGoalLine(ctx, gameTime);
      }
      // defense: the top area stays empty; meteors fall through it (6a).
    } else {
      const opponentCol = player2 ? player2.currentCol : enemy.currentCol;
      const opponentRow = player2 ? player2.currentRow : enemy.currentRow;
      this.renderGrid(ctx, enemyBoard, this.enemyOriginX, this.enemyOriginY, 'enemy', opponentCol, opponentRow);
    }

    // 4. Player Grid
    this.renderGrid(ctx, playerBoard, this.playerOriginX, this.playerOriginY, 'player', player.currentCol, player.currentRow);

    // 4b. Rear cores (behind each board, central 5 columns).
    // Arcade: no enemy core ever; the player core only exists in defense
    // (mega/rush have the rear core disabled).
    if (!isRoyale && !arcade && enemyCore) this.renderCore(ctx, enemyCore, this.enemyOriginX, this.enemyOriginY - 22, false);
    if (playerCore && (!arcade || arcade.mode === 'defense')) this.renderCore(ctx, playerCore, this.playerOriginX, this.playerOriginY + GRID_ROWS * (this.cellH + this.gap) - this.gap, true);

    // 5. Lasers
    this.renderLasers(ctx, particleSystem);

    // 6. Projectiles
    this.renderProjectiles(ctx, projectileMgr, gameTime);

    // 6a. Royale incoming warning lines (0.4s before the projectile drops).
    if (isRoyale && portalWarnings && portalWarnings.length > 0) {
      this.renderPortalWarnings(ctx, portalWarnings, gameTime);
    }

    // 6b. Arcade: falling meteors (defense) + mega-boss laser telegraphs.
    if (arcade?.mode === 'defense' && arcade.meteors.length > 0) {
      this.renderMeteors(ctx, arcade.meteors, gameTime);
    }
    if (arcade?.mode === 'mega' && arcade.laserCols.length > 0) {
      this.renderLaserTelegraphs(ctx, arcade.laserCols, gameTime);
    }

    // 6b2. Sniper beam telegraphs (0.35s red aim line before the beam fires).
    if (beamTelegraphs && beamTelegraphs.length > 0) {
      this.renderBeamTelegraphs(ctx, beamTelegraphs, gameTime);
    }

    // 6c. Shrink walls (over the boards, under the characters)
    if (shrinkPhase === 'shrinking' || shrinkPhase === 'closed') {
      if (!isRoyale) this.renderShrinkWall(ctx, shrinkRect2 ?? null, this.enemyOriginX, this.enemyOriginY, gameTime);
      this.renderShrinkWall(ctx, shrinkRect ?? null, this.playerOriginX, this.playerOriginY, gameTime);
    }

    // 7. Characters
    if (player2) {
      this.renderPlayer(ctx, player2, gameTime, enemyBoard, shrinkRect2 ?? null);
    } else if (!isRoyale && !arcade) {
      this.renderEnemy(ctx, enemy, gameTime, shrinkRect2 ?? null);
    }
    this.renderPlayer(ctx, player, gameTime, playerBoard, shrinkRect ?? null);

    // 8. Shockwaves & Particles
    this.renderShockwaves(ctx, particleSystem);
    this.renderParticles(ctx, particleSystem);

    // 8b. Neutral zone watermark on top so flying tiles never cover it
    this.renderNeutralZoneWatermark(ctx);

    // 9. Floating Combat Text
    this.renderFloatingTexts(ctx, particleSystem);

    // 10. Portrait cut-in (skill cast / combo 7+ / boss awakening).
    if (cutin) this.renderCutin(ctx, cutin);

    // 10b. Boss awakening: a short, faint red crack overlay while the
    // OMNI-AWAKENING cut-in runs (first 0.9s only — a warning tint,
    // never a full-screen flash).
    if (cutin && cutin.label === 'OMNI-AWAKENING') this.renderAwakeningCrack(ctx, cutin);

    // 11. v3.0 Phase 2 Zone 1: low-HP red vignette at the screen edge
    // when my HP drops to 30 or below (local 2P: either human).
    const lowHp =
      (player.hp > 0 && player.hp <= 30) || (player2 !== null && player2.hp > 0 && player2.hp <= 30);
    if (lowHp) this.renderLowHpVignette(ctx, gameTime);

    ctx.restore();
  }

  // v3.0 Phase 2 Zone 1: red vignette hugging the screen edge while
  // low on HP. Pulses gently so it reads as a warning, not a border.
  private renderLowHpVignette(ctx: CanvasRenderingContext2D, time: number) {
    const pulse = 0.2 + 0.08 * Math.sin(time * 5);
    const grad = ctx.createRadialGradient(
      this.canvasWidth / 2, this.canvasHeight / 2, Math.min(this.canvasWidth, this.canvasHeight) * 0.42,
      this.canvasWidth / 2, this.canvasHeight / 2, Math.max(this.canvasWidth, this.canvasHeight) * 0.72
    );
    grad.addColorStop(0, 'rgba(255, 0, 40, 0)');
    grad.addColorStop(1, `rgba(255, 0, 40, ${pulse})`);
    ctx.save();
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.canvasWidth, this.canvasHeight);
    ctx.restore();
  }

  // v3.0 Phase 3: boss awakening red crack overlay. A faint red edge
  // vignette plus jagged crack lines radiating from the boss (top
  // center), fading out over the first 0.9s of the 1.5s cut-in. The
  // geometry is fixed (no per-frame randomness) so it reads as cracks,
  // not noise, and the peak alpha (0.28) never hides the board.
  private renderAwakeningCrack(
    ctx: CanvasRenderingContext2D,
    cutin: { portrait: ArchetypeId; label: string; until: number; durationMs: number }
  ) {
    const remaining = cutin.until - performance.now();
    if (remaining <= 0) return;
    const elapsed = Math.max(0, cutin.durationMs - remaining);
    const flashMs = 900;
    if (elapsed > flashMs) return;
    const fade = 1 - elapsed / flashMs;
    const alpha = 0.28 * fade;
    ctx.save();
    // Faint red edge vignette.
    const grad = ctx.createRadialGradient(
      this.canvasWidth / 2, this.canvasHeight / 2, Math.min(this.canvasWidth, this.canvasHeight) * 0.4,
      this.canvasWidth / 2, this.canvasHeight / 2, Math.max(this.canvasWidth, this.canvasHeight) * 0.7
    );
    grad.addColorStop(0, 'rgba(255, 0, 51, 0)');
    grad.addColorStop(1, `rgba(255, 0, 51, ${alpha})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.canvasWidth, this.canvasHeight);
    // Crack lines radiating from the boss position (top center).
    // Written as offsets from the canvas center so the portrait world
    // (1080 wide) keeps the same shape; landscape is unchanged (960).
    const cx = this.canvasWidth / 2;
    const cracks: [number, number][][] = [
      [[0, 0], [-40, -60], [-80, -100], [-110, -150]],
      [[0, 0], [50, -70], [90, -120], [130, -160]],
      [[0, 0], [-70, -20], [-140, -40], [-200, -30]],
      [[0, 0], [70, -10], [140, 10], [210, -10]],
      [[0, 0], [-10, 70], [10, 130], [-20, 190]],
    ];
    ctx.strokeStyle = `rgba(255, 32, 64, ${alpha})`;
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'miter';
    for (const path of cracks) {
      ctx.beginPath();
      ctx.moveTo(cx + path[0][0], 210 + path[0][1]);
      for (let i = 1; i < path.length; i++) ctx.lineTo(cx + path[i][0], 210 + path[i][1]);
      ctx.stroke();
    }
    ctx.restore();
  }

  // v2.2 Phase 2: portrait cut-in at the right end of the neutral zone
  // (the only free canvas strip: the DOM cockpits cover both outer edges).
  // Slides in from the right, holds, then fades in the last 0.3s.
  private renderCutin(
    ctx: CanvasRenderingContext2D,
    cutin: { portrait: ArchetypeId; label: string; until: number; durationMs: number }
  ) {
    const img = this.portraitImages.get(cutin.portrait);
    if (!img || !img.complete || img.naturalWidth === 0) return;
    const remaining = cutin.until - performance.now();
    if (remaining <= 0) return;
    const elapsed = Math.max(0, cutin.durationMs - remaining);
    const slideIn = Math.min(1, elapsed / 250);
    const fadeOut = Math.min(1, remaining / 300);
    const alpha = Math.min(slideIn, fadeOut);
    const size = 130;
    // Right end of the neutral zone. Landscape parks the portrait at
    // 1342..1472 (the DOM right cockpit starts at x=1484). Portrait has
    // no side cockpits, so it parks at the right edge of the 1080 world.
    const rightEdge = this.layout === 'portrait' ? this.canvasWidth - 12 : 1472;
    const x = rightEdge - size + (1 - slideIn) * 60;
    const y = this.neutralZoneY + this.neutralZoneHeight / 2 - size / 2;
    const color = ARCHETYPES[cutin.portrait]?.color ?? '#FFFFFF';

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.shadowColor = color;
    ctx.shadowBlur = 24;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    this.drawRoundedRect(ctx, x, y, size, size, 16);
    ctx.fillStyle = '#0B0F1A';
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.save();
    this.drawRoundedRect(ctx, x, y, size, size, 16);
    ctx.clip();
    ctx.drawImage(img, x, y, size, size);
    ctx.restore();
    // Label pill under the portrait.
    ctx.font = '700 15px "Chakra Petch", monospace';
    ctx.textAlign = 'center';
    const label = cutin.label;
    const lw = ctx.measureText(label).width + 24;
    const ly = y + size + 8;
    ctx.fillStyle = 'rgba(3, 6, 12, 0.85)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    this.drawRoundedRect(ctx, x + size / 2 - lw / 2, ly, lw, 26, 13);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(label, x + size / 2, ly + 18);
    ctx.restore();
  }

  private renderBackground(ctx: CanvasRenderingContext2D, time: number) {
    // v3.0 Phase 2 Layer 0: flat #070A12 base (5-10% luminance) with a
    // faint center lift; sector tint/glow stays on top.
    const bgGrad = ctx.createRadialGradient(
      this.canvasWidth / 2,
      this.canvasHeight / 2,
      100,
      this.canvasWidth / 2,
      this.canvasHeight / 2,
      1100
    );
    bgGrad.addColorStop(0, '#0d1322');
    bgGrad.addColorStop(0.6, '#070a12');
    bgGrad.addColorStop(1, '#04060c');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, this.canvasWidth, this.canvasHeight);

    // v2.3: sector accent glow (all 6 stages of a sector share one theme).
    const stage = STAGES[Math.max(0, Math.min(this.stageId - 1, STAGES.length - 1))];
    const theme = SECTOR_THEMES[stage?.sector ?? 1];
    if (theme) {
      const glow = ctx.createRadialGradient(
        this.canvasWidth / 2, 0, 50,
        this.canvasWidth / 2, 0, 900
      );
      glow.addColorStop(0, theme.accent + '26');
      glow.addColorStop(1, theme.accent + '00');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, this.canvasWidth, this.canvasHeight);
    }
    // Even stages and sector/final bosses get a mood tint overlay.
    if (stage?.isFinalBoss) {
      ctx.fillStyle = 'rgba(120, 10, 40, 0.22)';
      ctx.fillRect(0, 0, this.canvasWidth, this.canvasHeight);
    } else if (stage?.isSectorBoss) {
      ctx.fillStyle = 'rgba(90, 20, 90, 0.20)';
      ctx.fillRect(0, 0, this.canvasWidth, this.canvasHeight);
    } else if (this.stageId % 2 === 0) {
      ctx.fillStyle = 'rgba(20, 50, 110, 0.14)';
      ctx.fillRect(0, 0, this.canvasWidth, this.canvasHeight);
    }

    // Subtle perspective grid lines (sector-tinted)
    ctx.strokeStyle = theme?.grid ?? 'rgba(40, 70, 110, 0.12)';
    ctx.lineWidth = 1;

    const gridSize = 48;
    const offset = (time * 20) % gridSize;

    ctx.beginPath();
    for (let x = 0; x <= this.canvasWidth; x += gridSize) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, this.canvasHeight);
    }
    for (let y = 0; y <= this.canvasHeight; y += gridSize) {
      ctx.moveTo(0, y + offset);
      ctx.lineTo(this.canvasWidth, y + offset);
    }
    ctx.stroke();
  }

  private renderNeutralZone(ctx: CanvasRenderingContext2D, time: number) {
    const totalW = GRID_COLS * this.cellW + (GRID_COLS - 1) * this.gap;
    const x = this.enemyOriginX;
    const y = this.neutralZoneY;
    const h = this.neutralZoneHeight;

    // Glowing boundary box
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
    ctx.strokeStyle = 'rgba(100, 140, 200, 0.25)';
    ctx.lineWidth = 2;
    ctx.strokeRect(x - 12, y, totalW + 24, h);
    ctx.fillRect(x - 12, y, totalW + 24, h);

    // Center collision line
    ctx.setLineDash([8, 8]);
    ctx.strokeStyle = 'rgba(255, 200, 50, 0.35)';
    ctx.beginPath();
    ctx.moveTo(x - 12, y + h / 2);
    ctx.lineTo(x + totalW + 12, y + h / 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // (Watermark text is drawn late via renderNeutralZoneWatermark.)

    // Column guides across neutral zone
    ctx.strokeStyle = 'rgba(50, 80, 130, 0.1)';
    ctx.lineWidth = 1;
    for (let c = 0; c <= GRID_COLS; c++) {
      const colX = x + c * (this.cellW + this.gap) - this.gap / 2;
      ctx.beginPath();
      ctx.moveTo(colX, y);
      ctx.lineTo(colX, y + h);
      ctx.stroke();
    }

    ctx.restore();
  }

  // Neutral zone watermark, drawn late so projectiles/particles pass under it.
  // v2.2: dark outline + brighter fill so it stays readable on white tiles.
  private renderNeutralZoneWatermark(ctx: CanvasRenderingContext2D) {
    ctx.save();
    ctx.font = '700 13px "Chakra Petch", monospace';
    ctx.textAlign = 'center';
    const text = '⚡ NEUTRAL CLASH ZONE · BLOCK-TO-BLOCK COLLISION ⚡';
    const tx = this.canvasWidth / 2;
    const ty = this.neutralZoneY + this.neutralZoneHeight / 2 + 5;
    ctx.strokeStyle = 'rgba(3, 6, 12, 0.85)';
    ctx.lineWidth = 4;
    ctx.strokeText(text, tx, ty);
    ctx.fillStyle = 'rgba(200, 225, 255, 0.55)';
    ctx.fillText(text, tx, ty);
    ctx.restore();
  }

  // GRID ROYALE (v2.4): the warp portal replaces the top board. It sits in
  // the Y <= 80 strip; my projectiles vanish into it and enemy projectiles
  // drop out of it. The 80..404 area below stays open flight space.
  private renderPortal(ctx: CanvasRenderingContext2D, time: number) {
    const cx = this.canvasWidth / 2;
    const cy = 40;
    const rx = 430;
    const ry = 30;
    ctx.save();

    // Outer glow ring (rotating dashes for a swirling gate feel).
    ctx.translate(cx, cy);
    ctx.rotate(0);
    const grad = ctx.createLinearGradient(-rx, 0, rx, 0);
    grad.addColorStop(0, '#33CCFF');
    grad.addColorStop(0.5, '#B57EDC');
    grad.addColorStop(1, '#FF3366');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 4;
    ctx.setLineDash([26, 14]);
    ctx.lineDashOffset = -time * 60;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Inner glow fill.
    const fill = ctx.createRadialGradient(0, 0, 4, 0, 0, rx);
    fill.addColorStop(0, 'rgba(181, 126, 220, 0.35)');
    fill.addColorStop(1, 'rgba(51, 204, 255, 0.05)');
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Label.
    ctx.save();
    ctx.font = '700 15px "Chakra Petch", monospace';
    ctx.textAlign = 'center';
    ctx.strokeStyle = 'rgba(3, 6, 12, 0.9)';
    ctx.lineWidth = 4;
    ctx.strokeText('WARP PORTAL · 전송 포탈', cx, cy + 5);
    ctx.fillStyle = 'rgba(220, 235, 255, 0.9)';
    ctx.fillText('WARP PORTAL · 전송 포탈', cx, cy + 5);
    ctx.restore();
  }

  // GRID ROYALE (v2.4): 0.4s warning line at the top of the column an
  // incoming projectile is about to drop from.
  private renderPortalWarnings(
    ctx: CanvasRenderingContext2D,
    warnings: { col: number; until: number }[],
    time: number
  ) {
    const pulse = 0.45 + 0.35 * Math.sin(time * 14);
    ctx.save();
    for (const w of warnings) {
      const x = this.enemyOriginX + w.col * (this.cellW + this.gap) + this.cellW / 2;
      ctx.strokeStyle = `rgba(255, 68, 68, ${pulse})`;
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.moveTo(x, this.enemyOriginY);
      ctx.lineTo(x, this.neutralZoneY);
      ctx.stroke();
      ctx.setLineDash([]);
      // Warning chevron at the portal edge.
      ctx.fillStyle = `rgba(255, 68, 68, ${Math.min(1, pulse + 0.3)})`;
      ctx.beginPath();
      ctx.moveTo(x - 12, this.enemyOriginY + 2);
      ctx.lineTo(x + 12, this.enemyOriginY + 2);
      ctx.lineTo(x, this.enemyOriginY + 18);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // ARCADE — 메가 보스 (상단 적 보드 자리, 9열 전체 너비).
  // 거대한 코어 + 회전 링 + 배리어/그로기 상태 + 약점 지령 + HP 바.
  private renderMegaBoss(ctx: CanvasRenderingContext2D, arcade: ArcadeRenderState, time: number) {
    const x0 = this.enemyOriginX;
    const y0 = this.enemyOriginY;
    const w = GRID_COLS * this.cellW + (GRID_COLS - 1) * this.gap;
    const h = GRID_ROWS * this.cellH + (GRID_ROWS - 1) * this.gap;
    const cx = x0 + w / 2;
    const cy = y0 + h / 2;
    const frac = Math.max(0, arcade.bossHp / arcade.bossMaxHp);
    const groggy = !arcade.barrier && time < arcade.groggyUntil;
    ctx.save();

    // Boss HP bar (full width, above the boss zone).
    const barY = y0 - 22;
    const barH = 22;
    ctx.fillStyle = 'rgba(12, 16, 28, 0.95)';
    ctx.strokeStyle = 'rgba(255, 51, 102, 0.6)';
    ctx.lineWidth = 2;
    this.drawRoundedRect(ctx, x0, barY, w, barH, 6);
    ctx.fill();
    ctx.stroke();
    if (frac > 0) {
      const grad = ctx.createLinearGradient(x0, barY, x0 + w, barY);
      grad.addColorStop(0, '#FF2244');
      grad.addColorStop(1, '#FF6688');
      ctx.fillStyle = grad;
      this.drawRoundedRect(ctx, x0 + 2, barY + 2, (w - 4) * frac, barH - 4, 4);
      ctx.fill();
    }
    ctx.font = '700 11px "Chakra Petch", monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(`MEGA BOSS ${Math.round(arcade.bossHp)} / ${arcade.bossMaxHp}`, cx, barY + barH / 2 + 4);

    // Boss body: layered diamond core with a rotating dashed ring.
    const pulse = 1 + 0.04 * Math.sin(time * 3);
    const r = 105 * pulse;
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 4);
    const bodyGrad = ctx.createRadialGradient(0, 0, 8, 0, 0, r);
    bodyGrad.addColorStop(0, frac > 0.5 ? '#FF2244' : frac > 0.25 ? '#CC1133' : '#770011');
    bodyGrad.addColorStop(1, 'rgba(20, 4, 12, 0.95)');
    ctx.fillStyle = bodyGrad;
    ctx.strokeStyle = groggy ? '#FFD166' : '#FF3366';
    ctx.lineWidth = groggy ? 5 : 3;
    ctx.shadowColor = groggy ? '#FFD166' : '#FF2244';
    ctx.shadowBlur = groggy ? 42 : 26;
    ctx.beginPath();
    ctx.rect(-r / 1.35, -r / 1.35, (r / 1.35) * 2, (r / 1.35) * 2);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.rotate(-Math.PI / 4);
    // Rotating dashed ring.
    ctx.strokeStyle = arcade.barrier ? 'rgba(51, 204, 255, 0.85)' : 'rgba(255, 209, 102, 0.9)';
    ctx.lineWidth = 3;
    ctx.setLineDash([22, 12]);
    ctx.lineDashOffset = -time * 50;
    ctx.beginPath();
    ctx.arc(0, 0, r + 16, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    // Inner eye.
    const eye = 26 + 5 * Math.sin(time * 5);
    ctx.fillStyle = groggy ? '#FFD166' : '#FFFFFF';
    ctx.beginPath();
    ctx.arc(0, 0, eye, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FF2244';
    ctx.beginPath();
    ctx.arc(0, 0, eye * 0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Status + weakness order text (centered under the core).
    ctx.save();
    ctx.textAlign = 'center';
    const labelY = cy + 108;
    if (groggy) {
      const flash = 0.6 + 0.4 * Math.sin(time * 12);
      ctx.font = '900 26px "Chakra Petch", monospace';
      ctx.strokeStyle = 'rgba(3, 6, 12, 0.9)';
      ctx.lineWidth = 5;
      ctx.strokeText('GROGGY! ×2.5', cx, labelY);
      ctx.fillStyle = `rgba(255, 209, 102, ${flash})`;
      ctx.fillText('GROGGY! ×2.5', cx, labelY);
    } else if (arcade.order) {
      ctx.font = '700 15px "Chakra Petch", monospace';
      ctx.strokeStyle = 'rgba(3, 6, 12, 0.9)';
      ctx.lineWidth = 4;
      const orderText = `약점 지령: ${weaknessOrderLabel(arcade.order)}`;
      ctx.strokeText(orderText, cx, labelY);
      ctx.fillStyle = '#FFD166';
      ctx.fillText(orderText, cx, labelY);
      // 7초 게이지.
      const remain = Math.max(0, arcade.orderDeadline - time);
      const gw = 260;
      const gy = labelY + 10;
      ctx.fillStyle = 'rgba(12, 16, 28, 0.9)';
      this.drawRoundedRect(ctx, cx - gw / 2, gy, gw, 8, 4);
      ctx.fill();
      ctx.fillStyle = remain > 2 ? '#FFD166' : '#FF4444';
      this.drawRoundedRect(ctx, cx - gw / 2, gy, gw * (remain / MEGA_ORDER_SEC), 8, 4);
      ctx.fill();
      ctx.font = '700 13px "Chakra Petch", monospace';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(`${remain.toFixed(1)}초`, cx, gy + 26);
    }
    if (arcade.barrier) {
      ctx.font = '700 13px "Chakra Petch", monospace';
      ctx.fillStyle = 'rgba(51, 204, 255, 0.9)';
      ctx.fillText('BARRIER · 받는 피해 20%', cx, y0 + h - 8);
    }
    ctx.restore();
  }

  // ARCADE — 오더 러시 목표 라인 (Y = 80).
  private renderGoalLine(ctx: CanvasRenderingContext2D, time: number) {
    const x0 = this.enemyOriginX;
    const w = GRID_COLS * this.cellW + (GRID_COLS - 1) * this.gap;
    const y = this.enemyOriginY;
    const pulse = 0.5 + 0.3 * Math.sin(time * 4);
    ctx.save();
    ctx.strokeStyle = `rgba(0, 255, 170, ${pulse})`;
    ctx.lineWidth = 3;
    ctx.setLineDash([18, 10]);
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x0 + w, y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = '700 15px "Chakra Petch", monospace';
    ctx.textAlign = 'center';
    ctx.strokeStyle = 'rgba(3, 6, 12, 0.9)';
    ctx.lineWidth = 4;
    ctx.strokeText('GOAL LINE · 목표 라인', this.canvasWidth / 2, y - 12);
    ctx.fillStyle = 'rgba(0, 255, 170, 0.9)';
    ctx.fillText('GOAL LINE · 목표 라인', this.canvasWidth / 2, y - 12);
    ctx.restore();
  }

  // ARCADE — 코어 디펜스 운석. 셀 단위로 그리며, 반파된 셀은 금이 간다.
  private renderMeteors(ctx: CanvasRenderingContext2D, meteors: ArcadeMeteor[], time: number) {
    const stepX = this.cellW + this.gap;
    const stepY = this.cellH + this.gap;
    ctx.save();
    for (const m of meteors) {
      const hex = COLOR_HEX[m.color];
      for (const cell of m.cells) {
        if (cell.destroyed) continue;
        const x = m.x + cell.relCol * stepX;
        const y = m.y + cell.relRow * stepY;
        const damaged = cell.hp < cell.maxHp;
        ctx.shadowColor = hex;
        ctx.shadowBlur = 12;
        ctx.fillStyle = damaged ? '#1A1218' : hex;
        ctx.globalAlpha = damaged ? 0.85 : 0.95;
        this.drawRoundedRect(ctx, x + 2, y + 2, this.cellW - 4, this.cellH - 4, 8);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.globalAlpha = 1;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
        ctx.lineWidth = 2;
        this.drawRoundedRect(ctx, x + 2, y + 2, this.cellW - 4, this.cellH - 4, 8);
        ctx.stroke();
        if (damaged) {
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(x + this.cellW * 0.3, y + 3);
          ctx.lineTo(x + this.cellW * 0.45, y + this.cellH / 2);
          ctx.lineTo(x + this.cellW * 0.35, y + this.cellH - 3);
          ctx.stroke();
        }
      }
      // Meteor label (color + remaining HP) above the block.
      const alive = m.cells.filter((c) => !c.destroyed).length;
      ctx.font = '700 12px "Chakra Petch", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.fillText(`${alive}/${m.cells.length}`, m.x + (m.w * stepX) / 2, m.y - 6);
    }
    ctx.restore();
  }

  // ARCADE — 메가 보스 레이저 예고선 (1.2초간 플레이어 보드 열 위에 표시).
  // v3.0 sniper beam telegraph: a red aim line down one column, spanning
  // both boards and the neutral zone (the beam's full path). Same visual
  // language as the mega-boss laser telegraph (translucent red band +
  // dashed border), but the band brightens as the 0.35s telegraph runs
  // out so the firing moment reads clearly.
  private renderBeamTelegraphs(
    ctx: CanvasRenderingContext2D,
    beams: { owner: 'player' | 'enemy'; col: number; fireAt: number }[],
    time: number
  ) {
    const step = this.cellW + this.gap;
    const top = this.enemyOriginY;
    const bottom = this.playerOriginY + GRID_ROWS * step - this.gap;
    ctx.save();
    for (const b of beams) {
      // 0.35s telegraph (GameEngine.BEAM_TELEGRAPH_SEC) — the band starts
      // faint and brightens toward the firing moment.
      const remaining = Math.max(0, b.fireAt - time);
      const frac = 1 - remaining / 0.35;
      const pulse = 0.12 + 0.4 * frac + 0.08 * Math.sin(time * 20);
      const x = this.playerOriginX + b.col * step;
      ctx.fillStyle = `rgba(255, 34, 68, ${pulse})`;
      ctx.fillRect(x, top, this.cellW, bottom - top);
      ctx.strokeStyle = `rgba(255, 34, 68, ${Math.min(1, pulse + 0.35)})`;
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 8]);
      ctx.strokeRect(x + 1.5, top + 1.5, this.cellW - 3, bottom - top - 3);
      ctx.setLineDash([]);
      ctx.font = '900 22px "Chakra Petch", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText('!', x + this.cellW / 2, top + 30);
    }
    ctx.restore();
  }

  private renderLaserTelegraphs(ctx: CanvasRenderingContext2D, cols: number[], time: number) {
    const pulse = 0.3 + 0.25 * Math.sin(time * 16);
    const step = this.cellW + this.gap;
    const boardBottom = this.playerOriginY + GRID_ROWS * step - this.gap;
    ctx.save();
    for (const col of cols) {
      const x = this.playerOriginX + col * step;
      ctx.fillStyle = `rgba(255, 34, 68, ${pulse})`;
      ctx.fillRect(x, this.playerOriginY, this.cellW, boardBottom - this.playerOriginY);
      ctx.strokeStyle = `rgba(255, 34, 68, ${Math.min(1, pulse + 0.35)})`;
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 8]);
      ctx.strokeRect(x + 1.5, this.playerOriginY + 1.5, this.cellW - 3, boardBottom - this.playerOriginY - 3);
      ctx.setLineDash([]);
      ctx.font = '900 22px "Chakra Petch", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText('!', x + this.cellW / 2, this.playerOriginY + 30);
    }
    ctx.restore();
  }

  // v2.2 rear core: a slim bar behind the board spanning the central 5
  // columns (hotfix 2026-11-21: widened from central 3). Crack lines
  // deepen at 60% and 30% HP.
  private renderCore(
    ctx: CanvasRenderingContext2D,
    core: CoreState,
    originX: number,
    y: number,
    isPlayer: boolean
  ) {
    const step = this.cellW + this.gap;
    const x = originX + 2 * step;
    const w = 5 * this.cellW + 4 * this.gap;
    const h = 22;
    const frac = Math.max(0, core.hp / core.maxHp);

    ctx.save();
    // Base slab
    ctx.fillStyle = 'rgba(12, 16, 28, 0.95)';
    ctx.strokeStyle = isPlayer ? 'rgba(0, 255, 170, 0.5)' : 'rgba(255, 51, 102, 0.5)';
    ctx.lineWidth = 2;
    this.drawRoundedRect(ctx, x, y, w, h, 6);
    ctx.fill();
    ctx.stroke();
    // HP fill
    if (frac > 0) {
      const grad = ctx.createLinearGradient(x, y, x + w, y);
      grad.addColorStop(0, '#FF2244');
      grad.addColorStop(1, '#FF6688');
      ctx.fillStyle = grad;
      this.drawRoundedRect(ctx, x + 2, y + 2, (w - 4) * frac, h - 4, 4);
      ctx.fill();
    }
    // v2.2 Phase 2: 50% collapse tick — the line the bar must not cross.
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + w / 2, y + 2);
    ctx.lineTo(x + w / 2, y + h - 2);
    ctx.stroke();
    // Crack lines
    if (core.crack >= 1) {
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x + w * 0.3, y + 2);
      ctx.lineTo(x + w * 0.38, y + h / 2);
      ctx.lineTo(x + w * 0.32, y + h - 2);
      ctx.stroke();
    }
    if (core.crack >= 2) {
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)';
      ctx.beginPath();
      ctx.moveTo(x + w * 0.65, y + 2);
      ctx.lineTo(x + w * 0.58, y + h / 2);
      ctx.lineTo(x + w * 0.68, y + h - 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + w * 0.5, y + 2);
      ctx.lineTo(x + w * 0.52, y + h - 2);
      ctx.stroke();
    }
    // Label
    ctx.font = '700 11px "Chakra Petch", monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(`CORE ${core.hp}/${core.maxHp}`, x + w / 2, y + h / 2 + 4);
    ctx.restore();
  }

  // v3.0 Phase 2 Layer 1: shrink wall is a dark veil over the board
  // outside the safe rect plus a 2px red laser inner border (the old
  // red translucent bands are gone — they read as damage, not a wall).
  private renderShrinkWall(
    ctx: CanvasRenderingContext2D,
    rect: ShrinkRect | null,
    originX: number,
    originY: number,
    time: number
  ) {
    if (!rect) return;
    const totalW = GRID_COLS * this.cellW + (GRID_COLS - 1) * this.gap;
    const totalH = GRID_ROWS * this.cellH + (GRID_ROWS - 1) * this.gap;
    const bx = originX;
    const by = originY;

    ctx.save();
    ctx.fillStyle = 'rgba(15, 0, 5, 0.72)';
    if (rect.y > by) ctx.fillRect(bx, by, totalW, rect.y - by);
    const bottom = rect.y + rect.h;
    if (bottom < by + totalH) ctx.fillRect(bx, bottom, totalW, by + totalH - bottom);
    if (rect.x > bx) ctx.fillRect(bx, rect.y, rect.x - bx, rect.h);
    const right = rect.x + rect.w;
    if (right < bx + totalW) ctx.fillRect(right, rect.y, bx + totalW - right, rect.h);
    if (rect.w > 0 && rect.h > 0) {
      ctx.strokeStyle = `rgba(255, 40, 60, ${0.75 + Math.sin(time * 6) * 0.2})`;
      ctx.lineWidth = 2;
      ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
    }
    ctx.restore();
  }

  private renderGrid(
    ctx: CanvasRenderingContext2D,
    board: GridBoard,
    originX: number,
    originY: number,
    owner: 'player' | 'enemy',
    currentCol: number,
    currentRow: number
  ) {
    const totalW = GRID_COLS * this.cellW + (GRID_COLS - 1) * this.gap;
    const totalH = GRID_ROWS * this.cellH + (GRID_ROWS - 1) * this.gap;

    ctx.save();

    // Board container border (rounded bubble frame)
    ctx.strokeStyle = owner === 'player' ? 'rgba(0, 255, 170, 0.35)' : 'rgba(255, 51, 102, 0.35)';
    ctx.lineWidth = 2;
    this.drawRoundedRect(ctx, originX - 10, originY - 10, totalW + 20, totalH + 20, 18);
    ctx.stroke();

    // Board title tag
    ctx.font = '700 12px "Chakra Petch", monospace';
    ctx.fillStyle = owner === 'player' ? '#00FFAA' : '#FF3366';
    ctx.textAlign = 'left';
    ctx.fillText(
      owner === 'player' ? '● PLAYER GRID (9x5)' : '▲ ENEMY HOSTILE GRID (9x5)',
      originX,
      originY - 18
    );

    // v2.2 Phase 2: frontline glow — the boundary of the front 2 rows
    // (player rows 0-1, enemy rows 3-4) where the x1.20/x1.15 bonus
    // applies. v3.0 Phase 2: no shadowBlur in the board loop — the glow
    // is a wide faint stroke under a thin bright one.
    {
      const rowStep = this.cellH + this.gap;
      const frontY =
        owner === 'player'
          ? originY + 2 * rowStep - this.gap / 2
          : originY + 3 * rowStep - this.gap / 2;
      const glowColor = owner === 'player' ? '0, 255, 170' : '255, 51, 102';
      ctx.save();
      ctx.lineWidth = 5;
      ctx.strokeStyle = `rgba(${glowColor}, 0.18)`;
      ctx.beginPath();
      ctx.moveTo(originX, frontY);
      ctx.lineTo(originX + totalW, frontY);
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = `rgba(${glowColor}, 0.55)`;
      ctx.beginPath();
      ctx.moveTo(originX, frontY);
      ctx.lineTo(originX + totalW, frontY);
      ctx.stroke();
      ctx.restore();
    }

    // Render individual tiles
    for (let r = 0; r < GRID_ROWS; r++) {
      for (let c = 0; c < GRID_COLS; c++) {
        const tile = board.tiles[r][c];
        let tx = originX + c * (this.cellW + this.gap);
        const ty = originY + r * (this.cellH + this.gap);
        // v2.2 Phase 2: rejected launch — the tile shakes 3px side to side.
        if (
          this.rejectTile &&
          this.rejectTile.owner === owner &&
          this.rejectTile.col === c &&
          this.rejectTile.row === r &&
          performance.now() < this.rejectTile.until
        ) {
          tx += Math.sin(performance.now() / 16) * 3;
        }

        // Find if this tile belongs to an active cluster
        const cluster = board.getClusterAt(c, r);
        const isActivePad = cluster ? cluster.isActivePad : false;

        this.renderTile(
          ctx,
          tx,
          ty,
          this.cellW,
          this.cellH,
          tile.color,
          tile.cooldownRemaining,
          tile.cooldownMax,
          isActivePad,
          c === currentCol && r === currentRow,
          tile.pulsePhase,
          cluster?.shapeType,
          board.isTileLocked(c, r)
        );
      }
    }

    // Draw active cluster connection borders
    this.renderClusterOutlines(ctx, board, originX, originY);

    ctx.restore();
  }

  private renderTile(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    color: 'red' | 'blue' | 'yellow' | null,
    cooldownRemaining: number,
    cooldownMax: number,
    isActivePad: boolean,
    isHovered: boolean,
    pulsePhase: number,
    shapeType?: string,
    isLocked: boolean = false
  ) {
    // Round bubble tiles. Radius is clamped so small cells stay pill-like
    // instead of collapsing into circles.
    const radius = Math.min(14, w / 2 - 2, h / 2 - 2);

    // v3.0 Phase 2 Layer 1: locked tile (collapsed column or shrink
    // wall) is a Void — fully darkened empty space with one inner dashed
    // border line, so it never reads as a tile that could still join a
    // cluster. (The old red X box is gone.)
    if (isLocked) {
      ctx.fillStyle = 'rgba(4, 6, 11, 0.96)';
      this.drawRoundedRect(ctx, x, y, w, h, radius);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 5]);
      this.drawRoundedRect(ctx, x + 3, y + 3, w - 6, h - 6, Math.max(2, radius - 3));
      ctx.stroke();
      ctx.setLineDash([]);
      return;
    }

    // Cooldown tile state: dark rubble with a few settled shard fragments
    // (deterministic per tile so they don't shimmer between frames).
    if (!color) {
      ctx.fillStyle = 'rgba(20, 25, 38, 0.8)';
      ctx.strokeStyle = 'rgba(50, 60, 80, 0.4)';
      ctx.lineWidth = 1.5;
      this.drawRoundedRect(ctx, x, y, w, h, radius);
      ctx.fill();
      ctx.stroke();

      const seed = this.hash2(x, y);
      ctx.fillStyle = 'rgba(130, 150, 180, 0.28)';
      for (let i = 0; i < 3; i++) {
        const sx = x + w * (0.22 + 0.3 * this.hash2(seed, i * 7 + 1));
        const sy = y + h * (0.25 + 0.5 * this.hash2(seed, i * 13 + 2));
        const s = 3 + this.hash2(seed, i * 5 + 3) * 4;
        const a = this.hash2(seed, i * 11 + 4) * Math.PI;
        ctx.beginPath();
        ctx.moveTo(sx + Math.cos(a) * s, sy + Math.sin(a) * s);
        ctx.lineTo(sx + Math.cos(a + 2.1) * s, sy + Math.sin(a + 2.1) * s);
        ctx.lineTo(sx + Math.cos(a + 4.2) * s, sy + Math.sin(a + 4.2) * s);
        ctx.closePath();
        ctx.fill();
      }

      // v3.0 Phase 2 Layer 1: bottom-to-top refill gauge — the tile
      // fills upward as its cooldown runs out (replaces the old circular
      // arc + seconds text).
      const progress = cooldownMax > 0 ? Math.max(0, Math.min(1, 1 - cooldownRemaining / cooldownMax)) : 1;
      const gaugeH = (h - 12) * progress;
      if (gaugeH > 0) {
        ctx.fillStyle = 'rgba(100, 140, 200, 0.4)';
        this.drawRoundedRect(ctx, x + 6, y + h - 6 - gaugeH, w - 12, gaugeH, 4);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(100, 120, 160, 0.45)';
      ctx.lineWidth = 1.5;
      this.drawRoundedRect(ctx, x + 6, y + 6, w - 12, h - 12, 4);
      ctx.stroke();
      return;
    }

    // Active color tile
    const hex = COLOR_HEX[color];
    const pulse = 0.85 + Math.sin(pulsePhase) * 0.15;

    // Gradient fill
    const tileGrad = ctx.createLinearGradient(x, y, x, y + h);
    if (color === 'red') {
      tileGrad.addColorStop(0, `rgba(255, 51, 102, ${isActivePad ? 0.35 * pulse : 0.18})`);
      tileGrad.addColorStop(1, `rgba(180, 20, 60, ${isActivePad ? 0.45 * pulse : 0.25})`);
    } else if (color === 'blue') {
      tileGrad.addColorStop(0, `rgba(51, 204, 255, ${isActivePad ? 0.35 * pulse : 0.18})`);
      tileGrad.addColorStop(1, `rgba(20, 120, 190, ${isActivePad ? 0.45 * pulse : 0.25})`);
    } else {
      tileGrad.addColorStop(0, `rgba(255, 204, 0, ${isActivePad ? 0.35 * pulse : 0.18})`);
      tileGrad.addColorStop(1, `rgba(190, 140, 10, ${isActivePad ? 0.45 * pulse : 0.25})`);
    }

    ctx.fillStyle = tileGrad;
    ctx.strokeStyle = isActivePad ? hex : `${hex}66`;
    ctx.lineWidth = isActivePad ? (isHovered ? 3.5 : 2.5) : 1.2;

    this.drawRoundedRect(ctx, x, y, w, h, radius);
    ctx.fill();
    ctx.stroke();

    // Hairline cracks: two deterministic fractures per tile, clipped to the
    // rounded shape so they never spill past the edge. Subtle on idle
    // tiles, a touch stronger on primed pads.
    ctx.save();
    this.drawRoundedRect(ctx, x, y, w, h, radius);
    ctx.clip();
    const crackSeed = this.hash2(x, y);
    const ccx = x + w / 2;
    const ccy = y + h / 2;
    ctx.strokeStyle = `rgba(0, 0, 0, ${isActivePad ? 0.28 : 0.18})`;
    ctx.lineWidth = 1;
    ctx.lineCap = 'round';
    for (let i = 0; i < 2; i++) {
      const a0 = this.hash2(crackSeed, i * 17 + 1) * Math.PI * 2;
      const a1 = a0 + (this.hash2(crackSeed, i * 29 + 2) - 0.5) * 1.2;
      const r0 = Math.min(w, h) * 0.18;
      const r1 = Math.min(w, h) * 0.52;
      const mx = ccx + Math.cos(a0) * r0;
      const my = ccy + Math.sin(a0) * r0;
      const ex = ccx + Math.cos(a1) * r1;
      const ey = ccy + Math.sin(a1) * r1;
      ctx.beginPath();
      ctx.moveTo(ccx, ccy);
      ctx.lineTo(mx, my);
      ctx.lineTo(ex, ey);
      ctx.stroke();
    }
    // One white glint facet next to the cracks.
    ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.beginPath();
    ctx.moveTo(x + w * 0.18, y + h * 0.22);
    ctx.lineTo(x + w * 0.42, y + h * 0.18);
    ctx.lineTo(x + w * 0.3, y + h * 0.42);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // v3.0 Phase 2 Layer 1: colorblind symbol — hollow low-alpha
    // geometry at tile center (red outline triangle, blue outline
    // square, yellow outline circle).
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
    ctx.lineWidth = 2;
    const scx = x + w / 2;
    const scy = y + h / 2;
    if (color === 'red') {
      ctx.beginPath();
      ctx.moveTo(scx, scy - 9);
      ctx.lineTo(scx + 9, scy + 7);
      ctx.lineTo(scx - 9, scy + 7);
      ctx.closePath();
      ctx.stroke();
    } else if (color === 'blue') {
      ctx.strokeRect(scx - 8, scy - 8, 16, 16);
    } else {
      ctx.beginPath();
      ctx.arc(scx, scy, 9, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // Inner neon highlight for active pads
    if (isActivePad) {
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.4 * pulse})`;
      ctx.lineWidth = 1;
      this.drawRoundedRect(ctx, x + 3, y + 3, w - 6, h - 6, radius - 2);
      ctx.stroke();
    }

    // v3.0 Phase 2 Layer 1: no English text on tiles — the cluster
    // shape + size now live in the centroid badge (renderClusterOutlines).

    // Crosshair target overlay if character is standing on this tile
    // (soft rounded corner brackets).
    if (isHovered) {
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      const cornerSize = 10;
      // Top-left
      ctx.beginPath();
      ctx.moveTo(x + cornerSize, y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y + cornerSize);
      ctx.stroke();
      // Top-right
      ctx.beginPath();
      ctx.moveTo(x + w - cornerSize, y);
      ctx.lineTo(x + w, y);
      ctx.lineTo(x + w, y + cornerSize);
      ctx.stroke();
      // Bottom-left
      ctx.beginPath();
      ctx.moveTo(x, y + h - cornerSize);
      ctx.lineTo(x, y + h);
      ctx.lineTo(x + cornerSize, y + h);
      ctx.stroke();
      // Bottom-right
      ctx.beginPath();
      ctx.moveTo(x + w, y + h - cornerSize);
      ctx.lineTo(x + w, y + h);
      ctx.lineTo(x + w - cornerSize, y + h);
      ctx.stroke();
    }
  }

  // Draw connected bridges or border glow between active cluster tiles
  private renderClusterOutlines(
    ctx: CanvasRenderingContext2D,
    board: GridBoard,
    originX: number,
    originY: number
  ) {
    for (const cluster of board.clusters) {
      if (!cluster.isActivePad) continue;

      const hex = COLOR_HEX[cluster.color];
      ctx.strokeStyle = `${hex}CC`;
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Draw bridge lines between adjacent tiles in the same cluster
      for (const t of cluster.tiles) {
        const tx = originX + t.col * (this.cellW + this.gap) + this.cellW / 2;
        const ty = originY + t.row * (this.cellH + this.gap) + this.cellH / 2;

        // Check right
        if (cluster.tiles.some((ot) => ot.col === t.col + 1 && ot.row === t.row)) {
          const nextTx = originX + (t.col + 1) * (this.cellW + this.gap) + this.cellW / 2;
          ctx.beginPath();
          ctx.moveTo(tx + this.cellW / 2 - 4, ty);
          ctx.lineTo(nextTx - this.cellW / 2 + 4, ty);
          ctx.stroke();
        }
        // Check down
        if (cluster.tiles.some((ot) => ot.col === t.col && ot.row === t.row + 1)) {
          const nextTy = originY + (t.row + 1) * (this.cellH + this.gap) + this.cellH / 2;
          ctx.beginPath();
          ctx.moveTo(tx, ty + this.cellH / 2 - 4);
          ctx.lineTo(tx, nextTy - this.cellH / 2 + 4);
          ctx.stroke();
        }
      }

      // v3.0 Phase 2 Layer 1: cluster badge — one shape symbol + size
      // number in a dark pill at the centroid (spear ▲, wall ▬, homing
      // ⌖, meteor ✦; a standard cluster shows the number only).
      const cx = cluster.tiles.reduce((a, t) => a + originX + t.col * (this.cellW + this.gap) + this.cellW / 2, 0) / cluster.tiles.length;
      const cy = cluster.tiles.reduce((a, t) => a + originY + t.row * (this.cellH + this.gap) + this.cellH / 2, 0) / cluster.tiles.length;
      const shapeSymbol =
        cluster.shapeType === 'spear' ? '▲' :
        cluster.shapeType === 'wall' ? '▬' :
        cluster.shapeType === 'homing' ? '⌖' :
        cluster.shapeType === 'meteor' ? '✦' : '';
      const badgeText = shapeSymbol ? `${shapeSymbol} ${cluster.tiles.length}` : String(cluster.tiles.length);
      ctx.save();
      ctx.font = '700 13px "Chakra Petch", monospace';
      ctx.textAlign = 'center';
      const textW = ctx.measureText(badgeText).width;
      const pillW = textW + 14;
      const pillH = 22;
      ctx.fillStyle = 'rgba(3, 6, 12, 0.85)';
      this.drawRoundedRect(ctx, cx - pillW / 2, cy - pillH / 2, pillW, pillH, 11);
      ctx.fill();
      ctx.strokeStyle = hex;
      ctx.lineWidth = 1.5;
      this.drawRoundedRect(ctx, cx - pillW / 2, cy - pillH / 2, pillW, pillH, 11);
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(badgeText, cx, cy + 4.5);
      ctx.restore();

      // v2.2 Phase 2: launch-lane rail — a faint vertical dotted line over
      // each of the cluster's columns (upward for the player board,
      // downward for the enemy board) so the firing line is visible.
      const cols = [...new Set(cluster.tiles.map((t) => t.col))];
      for (const col of cols) {
        const colCx = originX + col * (this.cellW + this.gap) + this.cellW / 2;
        const rows = cluster.tiles.filter((t) => t.col === col).map((t) => t.row);
        const minRow = Math.min(...rows);
        const maxRow = Math.max(...rows);
        ctx.save();
        ctx.strokeStyle = `${hex}2E`;
        ctx.setLineDash([4, 6]);
        ctx.lineWidth = 2;
        ctx.beginPath();
        if (board.owner === 'player') {
          ctx.moveTo(colCx, originY);
          ctx.lineTo(colCx, originY + minRow * (this.cellH + this.gap));
        } else {
          ctx.moveTo(colCx, originY + (maxRow + 1) * (this.cellH + this.gap) - this.gap);
          ctx.lineTo(colCx, originY + GRID_ROWS * (this.cellH + this.gap) - this.gap);
        }
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  private renderProjectiles(
    ctx: CanvasRenderingContext2D,
    projectileMgr: ProjectileManager,
    time: number
  ) {
    for (const p of projectileMgr.projectiles) {
      ctx.save();

      // Render each active cell in the shape
      for (const cell of p.cells) {
        if (cell.destroyed) continue;

        const cellX = p.x + cell.relCol * (p.cellWidth + this.gap);
        const cellY = p.y + cell.relRow * (p.cellHeight + this.gap);

        // Cell outer neon glow
        ctx.shadowColor = p.glowColor;
        ctx.shadowBlur = 14;

        // Cell body (round bubble block)
        ctx.fillStyle = p.glowColor;
        this.drawRoundedRect(ctx, cellX, cellY, p.cellWidth, p.cellHeight, 10);
        ctx.fill();

        // Inner core
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#FFFFFF';
        this.drawRoundedRect(ctx, cellX + 4, cellY + 4, p.cellWidth - 8, p.cellHeight - 8, 7);
        ctx.fill();

        // Crack seam across the core: the block reads as about to shatter.
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
        ctx.lineWidth = 1.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cellX + p.cellWidth * 0.2, cellY + p.cellHeight * 0.25);
        ctx.lineTo(cellX + p.cellWidth * 0.5, cellY + p.cellHeight * 0.5);
        ctx.lineTo(cellX + p.cellWidth * 0.78, cellY + p.cellHeight * 0.72);
        ctx.stroke();

        // If HP > 1, show durability count
        if (cell.hp > 1) {
          ctx.fillStyle = '#000000';
          ctx.font = '700 12px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText(`HP ${cell.hp}`, cellX + p.cellWidth / 2, cellY + p.cellHeight / 2 + 4);
        }
      }

      // Special shape cosmetic overlays
      if (p.shapeType === 'spear') {
        // Spear velocity trail
        ctx.strokeStyle = p.glowColor;
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        const tipY = p.owner === 'player' ? p.y : p.y + p.cellHeight;
        ctx.beginPath();
        ctx.moveTo(p.x + p.cellWidth / 2, tipY);
        ctx.lineTo(p.x + p.cellWidth / 2, tipY + (p.owner === 'player' ? 60 : -60));
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  // v3.0 Phase 2 Zone 1: diegetic character HUD — 50x6 HP bar (+30px
  // below the fighter, flips to -34px above on the edge row), 30 HP tick
  // marks (v3.0 base HP 120 = 4 segments; bigger max HP falls back to
  // quarters), a red residual bar that eases toward real HP, a white
  // shield overlay (shield max 25), discard pips, and a yellow wavy ring
  // while slowed.
  // v2.2 balance: buffRings draws the launch-buff rings — a dashed purple
  // ring while the transporter swap-link buff is up, a dashed yellow ring
  // while the speedster fire buff is up. Each ring fades as its window
  // (1.5s) runs out; both active (AI hybrid only) draws two rings.
  private renderCharacterHud(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    radius: number,
    hp: number,
    maxHp: number,
    displayHp: number,
    shield: number,
    discardStacks: number | null,
    slowTimer: number,
    time: number,
    flip: boolean,
    hpColor: string,
    swapBuffSec: number = 0,
    speedBuffSec: number = 0
  ) {
    const barW = 50;
    const barH = 6;
    const barY = flip ? y - 34 - barH : y + 30;
    const frac = Math.max(0, Math.min(1, hp / maxHp));
    const dispFrac = Math.max(0, Math.min(1, displayHp / maxHp));

    ctx.save();
    // Bar background
    ctx.fillStyle = 'rgba(3, 6, 12, 0.85)';
    this.drawRoundedRect(ctx, x - barW / 2, barY, barW, barH, 3);
    ctx.fill();
    // Red residual (damage ghost) + live HP on top
    if (dispFrac > 0) {
      ctx.fillStyle = 'rgba(255, 68, 85, 0.9)';
      this.drawRoundedRect(ctx, x - barW / 2, barY, barW * dispFrac, barH, 3);
      ctx.fill();
    }
    if (frac > 0) {
      ctx.fillStyle = hpColor;
      this.drawRoundedRect(ctx, x - barW / 2, barY, barW * frac, barH, 3);
      ctx.fill();
    }
    // 30 HP tick marks (v3.0: 120 HP = ticks at 30/60/90); larger max
    // HP (boss 300) falls back to quarter ticks so the bar stays clean.
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 1;
    const tickFracs: number[] =
      maxHp <= 150
        ? Array.from({ length: Math.floor((maxHp - 1) / 30) }, (_, i) => ((i + 1) * 30) / maxHp)
        : [0.25, 0.5, 0.75];
    for (const t of tickFracs) {
      const tx = x - barW / 2 + barW * t;
      ctx.beginPath();
      ctx.moveTo(tx, barY);
      ctx.lineTo(tx, barY + barH);
      ctx.stroke();
    }
    // Shield: white overlay on the bar (shield max 25)
    if (shield > 0) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      const sw = barW * Math.min(1, shield / MONOCHROME_SHIELD_MAX);
      this.drawRoundedRect(ctx, x - barW / 2, barY, sw, barH, 3);
      ctx.fill();
    }
    // Discard pips (3 x 4px dots under the bar)
    if (discardStacks !== null) {
      const pipY = flip ? barY - 10 : barY + barH + 6;
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = i < discardStacks ? '#00FFAA' : 'rgba(100, 116, 139, 0.6)';
        ctx.beginPath();
        ctx.arc(x - 9 + i * 9, pipY, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Yellow slow wave ring
    if (slowTimer > 0) {
      ctx.strokeStyle = 'rgba(255, 204, 0, 0.75)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let a = 0; a <= Math.PI * 2 + 0.01; a += Math.PI / 16) {
        const r = radius + 14 + Math.sin(a * 3 + time * 10) * 2.5;
        const px = x + Math.cos(a) * r;
        const py = y + Math.sin(a) * r;
        if (a === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    // v2.2 balance: launch-buff rings (dashed, fade with the window).
    const buffRings: { color: string; frac: number }[] = [];
    if (swapBuffSec > 0) {
      buffRings.push({ color: '#B57EDC', frac: Math.min(1, swapBuffSec / TRANSPORTER_SWAP_BUFF_SEC) });
    }
    if (speedBuffSec > 0) {
      buffRings.push({ color: '#FFCC00', frac: Math.min(1, speedBuffSec / SPEEDSTER_FIRE_BUFF_SEC) });
    }
    buffRings.forEach((ring, i) => {
      ctx.strokeStyle = ring.color;
      ctx.globalAlpha = 0.35 + 0.65 * ring.frac;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([7, 5]);
      ctx.lineDashOffset = -time * 30;
      ctx.beginPath();
      ctx.arc(x, y, radius + 10 + i * 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    });
    ctx.restore();
  }

  private renderPlayer(
    ctx: CanvasRenderingContext2D,
    player: PlayerCharacter,
    time: number,
    board?: GridBoard,
    shrinkRect?: ShrinkRect | null
  ) {
    const config = ARCHETYPES[player.archetypeId];
    const R = player.radius;
    const facingDown = player.isPlayer2;

    // Stance: tile under feet + cluster shape (drives lancer/wave/
    // speedster boosts and the painter core color).
    const tile = board?.tiles[player.currentRow]?.[player.currentCol];
    const tileColor: TileColor | null = tile?.color ?? null;
    const stanceShape = board?.getClusterAt(player.currentCol, player.currentRow)?.shapeType;

    const shapeOpts = {
      time,
      skillReady: player.skillCooldownRemaining <= 0,
      overdrive: player.overdriveActive,
      shield: player.shield > 0,
      tileColor,
      grabbedColor: player.grabbedTileColor,
      spearBoost: player.archetypeId === 'lancer' && stanceShape === 'spear',
      wallBoost: player.archetypeId === 'wave' && stanceShape === 'wall',
      speedBoost: player.archetypeId === 'speedster' && tileColor === 'yellow',
      flash: player.hitFlashTimer > 0,
    };

    ctx.save();
    ctx.translate(player.x, player.y);

    // Dash ghosts: 3 afterimages trailing the move direction.
    if (player.dashDurationRemaining > 0) {
      for (let i = 3; i >= 1; i--) {
        ctx.save();
        ctx.globalAlpha = 0.3 - i * 0.06;
        ctx.translate(-player.moveDir.x * 12 * i, -player.moveDir.y * 12 * i);
        ctx.rotate(facingDown ? Math.PI : 0);
        this.drawFighterShape(ctx, player.archetypeId, R, config.color, { ...shapeOpts, flash: false });
        ctx.restore();
      }
    }

    ctx.rotate(facingDown ? Math.PI : 0);
    if (player.dashDurationRemaining > 0) ctx.globalAlpha = 0.8;
    this.drawFighterShape(ctx, player.archetypeId, R, config.color, shapeOpts);
    ctx.globalAlpha = 1;
    ctx.restore();

    // State rings (screen space, unrotated).
    ctx.save();
    ctx.translate(player.x, player.y);
    // Skill ready: thin pulsing outer ring.
    if (player.skillCooldownRemaining <= 0) {
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.35 + 0.25 * Math.sin(time * 6)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, R + 8, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Shrink zone outside: red dashed noise ring.
    if (shrinkRect && !this.pointInRect(player.x, player.y, shrinkRect)) {
      ctx.strokeStyle = 'rgba(255, 40, 60, 0.85)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 5]);
      ctx.lineDashOffset = -time * 20;
      ctx.beginPath();
      ctx.arc(0, 0, R + 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // Overdrive aura (Monochrome)
    if (player.overdriveActive) {
      ctx.strokeStyle = 'rgba(255, 0, 50, 0.8)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, R + 12 + Math.sin(time * 15) * 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Shield aura (Monochrome: white outer ring per spec; other
    // archetypes keep the blue ring).
    if (player.shield > 0) {
      ctx.strokeStyle = player.archetypeId === 'monochrome' ? '#FFFFFF' : '#33CCFF';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, R + 8, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Dash Cooldown ring arc beneath player
    if (player.dashCooldownRemaining > 0) {
      const progress = 1 - (player.dashCooldownRemaining / player.dashCooldownMax);
      ctx.strokeStyle = 'rgba(0, 255, 170, 0.7)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, R + 6, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
      ctx.stroke();
    }
    // Grabbed tile orb if Transporter
    if (player.grabbedTileColor) {
      const orbColor = COLOR_HEX[player.grabbedTileColor];
      ctx.fillStyle = orbColor;
      ctx.shadowColor = orbColor;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(R + 14, -R, 10, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // v2.2 Phase 2: diegetic HP bar + discard pips + slow wave.
    this.renderCharacterHud(
      ctx, player.x, player.y, R,
      player.hp, player.maxHp, player.displayHp, player.shield,
      player.discardStacks, player.slowTimer, time,
      player.isPlayer2 ? player.currentRow === 0 : player.currentRow === GRID_ROWS - 1,
      player.isPlayer2 ? '#F87171' : '#34D399',
      player.swapBuffRemaining, player.speedBuffRemaining
    );
  }

  // v2.2 signature vector shapes. Every shape points UP (-Y) in local
  // space; the caller rotates P2 by PI. Common language: dark outline
  // (#0B0F1A, 2.5px) + archetype-color fill + white core, 3 layers.
  private drawFighterShape(
    ctx: CanvasRenderingContext2D,
    archetypeId: string,
    radius: number,
    color: string | CanvasGradient,
    opts: {
      time: number;
      skillReady?: boolean;
      overdrive?: boolean;
      shield?: boolean;
      tileColor?: TileColor | null;
      grabbedColor?: TileColor | null;
      spearBoost?: boolean;
      wallBoost?: boolean;
      speedBoost?: boolean;
      flash?: boolean;
      bossSkillColor?: string;
    }
  ) {
    const R = radius;
    const flash = !!opts.flash;
    const fill = flash ? '#FFFFFF' : color;
    const outline = '#070A12'; // v3.0 Phase 2 Layer 2: dark 2.5px outline

    ctx.save();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = outline;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.fillStyle = fill;
    // shadowColor takes a plain color string; gradients fall back to white.
    ctx.shadowColor = flash ? '#FFFFFF' : typeof color === 'string' ? color : '#FFFFFF';
    ctx.shadowBlur = flash ? 30 : 16;

    const core = (x: number, y: number, r: number) => {
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = flash ? 30 : 16;
      ctx.fillStyle = fill;
    };

    switch (archetypeId) {
      case 'lancer': {
        const tip = opts.spearBoost ? R * 1.15 : R;
        ctx.beginPath();
        ctx.moveTo(0, -tip);
        ctx.lineTo(R * 0.42, 0);
        ctx.lineTo(0, R * 0.85);
        ctx.lineTo(-R * 0.42, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Short reverse wings
        ctx.beginPath();
        ctx.moveTo(-R * 0.42, -R * 0.1);
        ctx.lineTo(-R * 0.85, -R * 0.42);
        ctx.lineTo(-R * 0.3, -R * 0.35);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(R * 0.42, -R * 0.1);
        ctx.lineTo(R * 0.85, -R * 0.42);
        ctx.lineTo(R * 0.3, -R * 0.35);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // White core diamond
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.moveTo(0, -R * 0.3);
        ctx.lineTo(R * 0.16, 0);
        ctx.lineTo(0, R * 0.3);
        ctx.lineTo(-R * 0.16, 0);
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'wave': {
        // Wide curved barrier arc (crescent band)
        ctx.beginPath();
        ctx.arc(0, R * 0.6, R * 0.95, Math.PI * 1.08, Math.PI * 1.92);
        ctx.arc(0, R * 0.6, R * 0.5, Math.PI * 1.92, Math.PI * 1.08, true);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        if (opts.wallBoost) {
          ctx.beginPath();
          ctx.arc(0, R * 0.6, R * 1.15, Math.PI * 1.12, Math.PI * 1.88);
          ctx.stroke();
        }
        core(0, R * 0.3, R * 0.22);
        break;
      }
      case 'sniper': {
        ctx.beginPath();
        ctx.arc(0, 0, R * 0.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // 4 crosshair ticks, top one protruding
        ctx.strokeStyle = fill;
        ctx.lineWidth = 3;
        const ticks = [
          { a: -Math.PI / 2, len: R * 1.22 },
          { a: Math.PI / 2, len: R * 1.0 },
          { a: 0, len: R * 1.0 },
          { a: Math.PI, len: R * 1.0 },
        ];
        for (const t of ticks) {
          ctx.beginPath();
          ctx.moveTo(Math.cos(t.a) * R * 0.8, Math.sin(t.a) * R * 0.8);
          ctx.lineTo(Math.cos(t.a) * t.len, Math.sin(t.a) * t.len);
          ctx.stroke();
        }
        // Rotating outer ring while the skill is ready
        if (opts.skillReady) {
          ctx.save();
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 2;
          ctx.setLineDash([8, 8]);
          ctx.lineDashOffset = -opts.time * 40;
          ctx.beginPath();
          ctx.arc(0, 0, R * 1.08, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
        core(0, 0, R * 0.28);
        break;
      }
      case 'painter': {
        // 4-direction rounded cross star
        const armW = R * 0.5;
        const armL = R * 0.9;
        this.drawRoundedRect(ctx, -armW / 2, -armL, armW, armL * 2, armW / 2);
        ctx.fill();
        ctx.stroke();
        this.drawRoundedRect(ctx, -armL, -armW / 2, armL * 2, armW, armW / 2);
        ctx.fill();
        ctx.stroke();
        // Rotating square core, tinted by the tile underfoot
        ctx.save();
        ctx.rotate(opts.time * 1.5);
        ctx.shadowBlur = 0;
        ctx.fillStyle = opts.tileColor ? COLOR_HEX[opts.tileColor] : '#FFFFFF';
        const s = R * 0.42;
        this.drawRoundedRect(ctx, -s / 2, -s / 2, s, s, 3);
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
        break;
      }
      case 'transporter': {
        // Two opposing half-discs
        ctx.save();
        if (opts.grabbedColor) ctx.rotate(opts.time * 3);
        ctx.beginPath();
        ctx.arc(-R * 0.38, 0, R * 0.5, Math.PI / 2, Math.PI * 1.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(R * 0.38, 0, R * 0.5, -Math.PI / 2, Math.PI / 2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        core(0, 0, R * 0.24);
        if (opts.grabbedColor) {
          ctx.fillStyle = COLOR_HEX[opts.grabbedColor];
          ctx.beginPath();
          ctx.arc(0, -R * 0.85, R * 0.16, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case 'speedster': {
        // Trailing tail (extends on yellow)
        const tailLen = opts.speedBoost ? R * 1.5 : R * 1.0;
        ctx.beginPath();
        ctx.moveTo(-R * 0.25, R * 0.35);
        ctx.lineTo(0, R * 0.35 + tailLen);
        ctx.lineTo(R * 0.25, R * 0.35);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Two forward chevrons (>>)
        ctx.strokeStyle = fill;
        ctx.lineWidth = R * 0.26;
        for (const off of [0, -R * 0.42]) {
          ctx.beginPath();
          ctx.moveTo(off - R * 0.15, -R * 0.62);
          ctx.lineTo(off + R * 0.42, 0);
          ctx.lineTo(off - R * 0.15, R * 0.62);
          ctx.stroke();
        }
        core(0, 0, R * 0.2);
        break;
      }
      case 'monochrome': {
        // Black octagon + crimson cracks + white horns
        ctx.fillStyle = flash ? '#FFFFFF' : '#111111';
        ctx.strokeStyle = flash ? '#FFFFFF' : '#FF0033';
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
          const px = Math.cos(a) * R;
          const py = Math.sin(a) * R;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Cracks (glow while overdriving)
        ctx.strokeStyle = opts.overdrive ? '#FF2244' : '#8A0020';
        ctx.shadowColor = opts.overdrive ? '#FF0033' : 'transparent';
        ctx.shadowBlur = opts.overdrive ? 12 : 0;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-R * 0.4, -R * 0.5);
        ctx.lineTo(0, 0);
        ctx.lineTo(R * 0.3, R * 0.55);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(R * 0.5, -R * 0.3);
        ctx.lineTo(R * 0.1, R * 0.1);
        ctx.stroke();
        ctx.shadowBlur = 0;
        // White horns
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.moveTo(-R * 0.75, -R * 0.55);
        ctx.lineTo(-R * 0.95, -R * 1.15);
        ctx.lineTo(-R * 0.45, -R * 0.8);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(R * 0.75, -R * 0.55);
        ctx.lineTo(R * 0.95, -R * 1.15);
        ctx.lineTo(R * 0.45, -R * 0.8);
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'boss': {
        // Large hexagon + crown horns + floating triangle shards
        ctx.fillStyle = flash ? '#FFFFFF' : '#770022';
        ctx.strokeStyle = '#FFD700';
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
          const px = Math.cos(a) * R;
          const py = Math.sin(a) * R;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Crown horns on top
        ctx.fillStyle = '#FFCC00';
        ctx.shadowColor = '#FFCC00';
        ctx.shadowBlur = 15;
        ctx.beginPath();
        ctx.moveTo(-R * 0.6, -R * 0.85);
        ctx.lineTo(-R * 0.45, -R * 1.25);
        ctx.lineTo(-R * 0.22, -R * 0.9);
        ctx.lineTo(0, -R * 1.35);
        ctx.lineTo(R * 0.22, -R * 0.9);
        ctx.lineTo(R * 0.45, -R * 1.25);
        ctx.lineTo(R * 0.6, -R * 0.85);
        ctx.closePath();
        ctx.fill();
        ctx.shadowBlur = 0;
        // 3 floating triangle shards orbiting
        ctx.fillStyle = '#FFD700';
        for (let i = 0; i < 3; i++) {
          const a = opts.time * 0.8 + (i * Math.PI * 2) / 3;
          const sx = Math.cos(a) * R * 1.35;
          const sy = Math.sin(a) * R * 1.35;
          ctx.beginPath();
          ctx.moveTo(sx, sy - 7);
          ctx.lineTo(sx + 6, sy + 5);
          ctx.lineTo(sx - 6, sy + 5);
          ctx.closePath();
          ctx.fill();
        }
        // Core takes the current boss skill's color
        ctx.fillStyle = opts.bossSkillColor ?? '#FF0055';
        ctx.beginPath();
        ctx.arc(0, 0, R * 0.32, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      default: {
        // Generic enemy drone: red hexagon with a downward white chevron
        // (screen space; the caller does not rotate enemy shapes).
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
          const px = Math.cos(a) * R * 0.9;
          const py = Math.sin(a) * R * 0.9;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.moveTo(0, R * 0.5);
        ctx.lineTo(R * 0.35, -R * 0.2);
        ctx.lineTo(-R * 0.35, -R * 0.2);
        ctx.closePath();
        ctx.fill();
        break;
      }
    }
    ctx.restore();
  }

  // v2.3 hybrid rendering: two archetype vector shapes layered — the
  // first at near-full size filled with a two-color gradient, the second
  // smaller on top in its own color. No separate art needed.
  private drawHybridFighterShape(
    ctx: CanvasRenderingContext2D,
    archA: string,
    archB: string,
    radius: number,
    opts: {
      time: number;
      skillReady?: boolean;
      overdrive?: boolean;
      shield?: boolean;
      tileColor?: TileColor | null;
      grabbedColor?: TileColor | null;
      spearBoost?: boolean;
      wallBoost?: boolean;
      speedBoost?: boolean;
      flash?: boolean;
      bossSkillColor?: string;
    }
  ) {
    const grad = ctx.createLinearGradient(-radius, -radius, radius, radius);
    grad.addColorStop(0, ARCHETYPES[archA as keyof typeof ARCHETYPES]?.color ?? '#FF3366');
    grad.addColorStop(1, ARCHETYPES[archB as keyof typeof ARCHETYPES]?.color ?? '#33CCFF');
    this.drawFighterShape(ctx, archA, radius * 0.95, grad, opts);
    ctx.save();
    ctx.globalAlpha = 0.92;
    this.drawFighterShape(
      ctx,
      archB,
      radius * 0.58,
      ARCHETYPES[archB as keyof typeof ARCHETYPES]?.color ?? '#33CCFF',
      opts
    );
    ctx.restore();
  }

  private pointInRect(x: number, y: number, rect: ShrinkRect | null): boolean {
    return !!rect && x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
  }

  public renderEnemy(ctx: CanvasRenderingContext2D, enemy: AIController, time: number = 0, shrinkRect?: ShrinkRect | null) {
    ctx.save();
    ctx.translate(enemy.x, enemy.y);
    const R = enemy.radius;
    if (enemy.isBoss) {
      this.drawFighterShape(ctx, 'boss', R, '#FF0055', {
        time,
        flash: enemy.hitFlashTimer > 0,
        overdrive: enemy.isBossOverdrive || enemy.awakened,
        bossSkillColor: BOSS_SKILL_COLORS[enemy.bossSkillCycle % BOSS_SKILL_COLORS.length],
      });
    } else if (enemy.archetypes.length >= 2) {
      // v2.3 hybrid: two signature shapes layered with a two-color gradient.
      this.drawHybridFighterShape(ctx, enemy.archetypes[0], enemy.archetypes[1], R, {
        time,
        flash: enemy.hitFlashTimer > 0,
        overdrive: enemy.overdriveActive,
        shield: enemy.shield > 0,
      });
    } else if (enemy.archetypes.length === 1) {
      const id = enemy.archetypes[0];
      this.drawFighterShape(ctx, id, R, ARCHETYPES[id].color, {
        time,
        flash: enemy.hitFlashTimer > 0,
        overdrive: enemy.overdriveActive,
        shield: enemy.shield > 0,
      });
    } else {
      this.drawFighterShape(ctx, 'drone', R, '#FF3366', { time, flash: enemy.hitFlashTimer > 0 });
    }
    ctx.restore();

    ctx.save();
    ctx.translate(enemy.x, enemy.y);
    // Boss aura ring (pulsing gold, red while overdriving; phase-2
    // awakening turns it crimson with a faster pulse + crack ring).
    if (enemy.isBoss) {
      const awakened = enemy.awakened;
      ctx.strokeStyle = awakened ? '#FF0033' : enemy.isBossOverdrive ? '#FF0000' : 'rgba(255, 180, 0, 0.8)';
      ctx.lineWidth = awakened ? 5 : 4;
      ctx.beginPath();
      ctx.arc(0, 0, R + 12 + Math.sin(time * (awakened ? 20 : 12)) * 5, 0, Math.PI * 2);
      ctx.stroke();
      if (awakened) {
        ctx.strokeStyle = 'rgba(255, 0, 51, 0.5)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 8]);
        ctx.lineDashOffset = -time * 30;
        ctx.beginPath();
        ctx.arc(0, 0, R + 20 + Math.sin(time * 20) * 3, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    } else {
      // Ring in the enemy's primary archetype color (red for the tutorial
      // drone, gold for sector bosses).
      const ringColor = enemy.isSectorBoss
        ? '#FFD700'
        : enemy.archetypes.length > 0
          ? ARCHETYPES[enemy.archetypes[0]].color
          : '#FF3366';
      ctx.strokeStyle = ringColor;
      ctx.lineWidth = enemy.isSectorBoss ? 4 : 3;
      ctx.beginPath();
      ctx.arc(0, 0, R + 6, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Shrink zone outside: red dashed ring
    if (shrinkRect && !this.pointInRect(enemy.x, enemy.y, shrinkRect)) {
      ctx.strokeStyle = 'rgba(255, 40, 60, 0.85)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 5]);
      ctx.lineDashOffset = -time * 20;
      ctx.beginPath();
      ctx.arc(0, 0, R + 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    // v2.2 Phase 2: diegetic HP bar (no discard pips for the AI).
    this.renderCharacterHud(
      ctx, enemy.x, enemy.y, R,
      enemy.hp, enemy.maxHp, enemy.displayHp, enemy.shield,
      null, enemy.slowTimer, time,
      enemy.currentRow === 0,
      '#F87171',
      enemy.swapBuffRemaining, enemy.speedBuffRemaining
    );
  }

  // Optimization (1.2/1.3): no save()/restore() and no shadowBlur in
  // the particle passes. The wide faint under-stroke replaces the old
  // glow; state is reset explicitly at the end of the loop.
  private renderLasers(ctx: CanvasRenderingContext2D, particleSystem: ParticleSystem) {
    ctx.globalCompositeOperation = 'lighter';
    for (const lb of particleSystem.laserBeams) {
      ctx.strokeStyle = lb.color;
      ctx.lineWidth = lb.width * 2.2;
      ctx.globalAlpha = lb.alpha * 0.3;
      ctx.beginPath();
      ctx.moveTo(lb.x1, lb.y1);
      ctx.lineTo(lb.x2, lb.y2);
      ctx.stroke();

      ctx.globalAlpha = lb.alpha;
      ctx.lineWidth = lb.width;
      ctx.stroke();

      // White laser core
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = lb.width * 0.4;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // Optimization (1.3): no save()/restore() per shockwave.
  private renderShockwaves(ctx: CanvasRenderingContext2D, particleSystem: ParticleSystem) {
    for (const sw of particleSystem.shockwaves) {
      ctx.strokeStyle = sw.color;
      ctx.lineWidth = 3;
      ctx.globalAlpha = sw.alpha;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // Optimization (1.2/1.3): the particle pass runs in one additive
  // ('lighter') batch. Circles are cached glow sprites (drawImage),
  // shards are additive triangles, squares are integer fillRects — no
  // shadowBlur, no save()/restore() per particle. fillStyle is only
  // reassigned when the color actually changes. Low quality renders
  // every particle as a plain square (no glow, no trails).
  private renderParticles(ctx: CanvasRenderingContext2D, particleSystem: ParticleSystem) {
    const ps = particleSystem;
    if (ps.particleCount === 0) return;
    ctx.globalCompositeOperation = 'lighter';
    let lastColor = '';
    if (ps.squaresOnly) {
      for (let i = 0; i < ps.particleCount; i++) {
        const p = ps.particles[i];
        if (p.color !== lastColor) {
          ctx.fillStyle = p.color;
          lastColor = p.color;
        }
        ctx.globalAlpha = p.alpha;
        const s = p.size | 0;
        ctx.fillRect((p.x - s / 2) | 0, (p.y - s / 2) | 0, s, s);
      }
    } else {
      for (let i = 0; i < ps.particleCount; i++) {
        const p = ps.particles[i];
        ctx.globalAlpha = p.alpha;
        if (p.shape === 'shard') {
          // Tumbling triangle fragment.
          if (p.color !== lastColor) {
            ctx.fillStyle = p.color;
            lastColor = p.color;
          }
          const a = p.angle ?? 0;
          const s = p.size * 0.62;
          ctx.beginPath();
          ctx.moveTo(p.x + Math.cos(a) * s, p.y + Math.sin(a) * s);
          ctx.lineTo(p.x + Math.cos(a + 2.1) * s, p.y + Math.sin(a + 2.1) * s);
          ctx.lineTo(p.x + Math.cos(a + 4.2) * s, p.y + Math.sin(a + 4.2) * s);
          ctx.closePath();
          ctx.fill();
        } else if (p.shape === 'square') {
          if (p.color !== lastColor) {
            ctx.fillStyle = p.color;
            lastColor = p.color;
          }
          const s = p.size | 0;
          ctx.fillRect((p.x - s / 2) | 0, (p.y - s / 2) | 0, s, s);
        } else if (p.shape === 'line') {
          // v3.0 Phase 2: sharp straight spark — a short line streaking
          // along its velocity (no fog, no glow blob).
          if (p.color !== lastColor) {
            ctx.strokeStyle = p.color;
            lastColor = p.color;
          }
          const len = p.size * 1.8;
          const mag = Math.hypot(p.vx, p.vy) || 1;
          const dx = (p.vx / mag) * len;
          const dy = (p.vy / mag) * len;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(p.x - dx, p.y - dy);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
        } else {
          // Circle / default (launch dust, glow dust): cached glow sprite.
          const sprite = ps.glowEnabled ? this.glowSprite(p.color) : null;
          if (sprite) {
            const d = p.size * 2.4;
            ctx.drawImage(sprite, (p.x - d / 2) | 0, (p.y - d / 2) | 0, d | 0, d | 0);
          } else {
            if (p.color !== lastColor) {
              ctx.fillStyle = p.color;
              lastColor = p.color;
            }
            ctx.beginPath();
            ctx.arc(p.x | 0, p.y | 0, (p.size / 2) | 0, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // Optimization (1.2/1.3): no save()/restore() per text and no
  // shadowBlur — the dark outline already keeps text readable over
  // bright tiles and dark bands alike.
  private renderFloatingTexts(ctx: CanvasRenderingContext2D, particleSystem: ParticleSystem) {
    if (particleSystem.floatingTexts.length === 0) return;
    ctx.textAlign = 'center';
    for (const ft of particleSystem.floatingTexts) {
      ctx.globalAlpha = ft.alpha;
      ctx.fillStyle = ft.color;
      ctx.font = `700 ${ft.fontSize}px "Chakra Petch", monospace`;
      // Dark outline (same as the neutral-zone watermark) so text stays
      // readable over bright tiles as well as dark bands.
      ctx.strokeStyle = 'rgba(3, 6, 12, 0.85)';
      ctx.lineWidth = Math.max(3, Math.round(ft.fontSize / 5));
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'start';
  }

  // Deterministic 0..1 hash for per-tile decoration (cracks, rubble) so
  // the texture is stable across frames instead of flickering.
  private hash2(a: number, b: number): number {
    const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
    return v - Math.floor(v);
  }

  private drawRoundedRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
}
