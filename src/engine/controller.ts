import type { ActionId, ClipId, PetConfig, RigPose } from './types';
import { CLIP_MAP, evaluatePose, lerpRigPose } from './clips';
import { resolveSpecies } from './species';
import { clamp, lerpAngle } from './math3d';
import { PetAudio } from './audio';

interface MotionSample {
  t: number;
  x: number;
  y: number;
  vx: number;
}

export class PetController {
  pointerX: number;
  pointerY: number;
  petX: number;
  petY: number;
  yaw = Math.PI * 0.25;
  pointerGap = 0;

  clip: ClipId = 'idle';
  clipTime = 0;
  idleTimer = 0;

  private prevPose: RigPose | null = null;
  private lastEvaluatedPose: RigPose | null = null;
  private blendElapsed = 1;
  private readonly blendDuration = 0.16;

  private transientClip: ClipId | null = null;
  private transientRemaining = 0;
  private scrollTimer = 0;
  private dragging = false;
  private loadingActive = false;
  private manualDemoAction: ActionId | null = null;
  private manualDemoTimer = 0;

  // Auto-run to yarn ball when user clicks "Drag yarn" in dock
  private yarnTarget: { x: number; y: number } | null = null;

  private motionHistory: MotionSample[] = [];
  private shakeCooldown = 0;
  private lastPointerX: number;
  private lastPointerY: number;
  private pointerInitialized = false;

  readonly audio = new PetAudio();

  constructor(startX = 360, startY = 260) {
    this.pointerX = startX;
    this.pointerY = startY;
    this.petX = startX;
    this.petY = startY;
    this.lastPointerX = startX;
    this.lastPointerY = startY;
  }

  syncAudio(cfg: PetConfig): void {
    this.audio.setEnabled(cfg.soundEnabled);
    this.audio.setVolume(cfg.volume);
  }

  onPointerMove(x: number, y: number, nowMs = performance.now()): void {
    if (!this.pointerInitialized) {
      this.pointerInitialized = true;
      this.pointerX = x;
      this.pointerY = y;
      this.petX = x;
      this.petY = y;
      this.lastPointerX = x;
      this.lastPointerY = y;
      return;
    }

    const dx = x - this.lastPointerX;
    const dy = y - this.lastPointerY;
    const dist = Math.hypot(dx, dy);
    this.pointerX = x;
    this.pointerY = y;

    if (dist > 2) {
      this.idleTimer = 0;
      this.yarnTarget = null;
      if (this.manualDemoAction === 'rest') {
        this.manualDemoAction = null;
      }
      this.motionHistory.push({ t: nowMs, x, y, vx: dx });
      this.pruneHistory(nowMs);
      this.detectShake(nowMs);
    }

    this.lastPointerX = x;
    this.lastPointerY = y;
  }

  private pruneHistory(nowMs: number): void {
    const cutoff = nowMs - 650;
    while (this.motionHistory.length > 0 && this.motionHistory[0].t < cutoff) {
      this.motionHistory.shift();
    }
  }

  private detectShake(nowMs: number): void {
    if (this.shakeCooldown > 0 || this.dragging || this.loadingActive) return;
    if (this.motionHistory.length < 6) return;

    let reversals = 0;
    let totalPath = 0;
    let lastSign = 0;

    for (let i = 1; i < this.motionHistory.length; i++) {
      const prev = this.motionHistory[i - 1];
      const curr = this.motionHistory[i];
      const dx = curr.x - prev.x;
      const dy = curr.y - prev.y;
      totalPath += Math.hypot(dx, dy);
      if (Math.abs(dx) > 7) {
        const sign = dx > 0 ? 1 : -1;
        if (lastSign !== 0 && sign !== lastSign) {
          reversals++;
        }
        lastSign = sign;
      }
    }

    if (reversals >= 4 && totalPath > 900) {
      this.motionHistory.length = 0;
      this.shakeCooldown = 3.8;
      this.triggerTransient('spin-fall', CLIP_MAP['spin-fall'].durationSec);
      this.audio.playDizzy();
    } else if (reversals >= 3 && totalPath > 250 && totalPath <= 900) {
      this.motionHistory.length = 0;
      this.shakeCooldown = 2.4;
      this.triggerTransient('purr-turn', 2.2);
      this.audio.playPurr();
    } else if (nowMs - this.motionHistory[0].t > 600 && reversals < 2) {
      this.motionHistory.splice(0, Math.floor(this.motionHistory.length / 2));
    }
  }

  onLeftClick(cfg: PetConfig): void {
    if (!cfg.reactClicks || this.dragging) return;
    this.idleTimer = 0;
    this.triggerTransient('left-paw', CLIP_MAP['left-paw'].durationSec);
    this.audio.playPawTap(false);
  }

  onRightClick(cfg: PetConfig): void {
    if (!cfg.reactClicks) return;
    this.idleTimer = 0;
    this.triggerTransient('right-paw', CLIP_MAP['right-paw'].durationSec);
    this.audio.playPawTap(false);
  }

  onMiddleClick(cfg: PetConfig): void {
    if (!cfg.reactClicks) return;
    this.idleTimer = 0;
    this.triggerTransient('both-paws', CLIP_MAP['both-paws'].durationSec);
    this.audio.playPawTap(true);
  }

  onScroll(cfg: PetConfig): void {
    if (!cfg.reactScroll) return;
    this.idleTimer = 0;
    this.scrollTimer = 0.68;
    if (this.clip !== 'roll') {
      this.setClip('roll');
      this.audio.playRoll();
    }
  }

  setDragging(active: boolean): void {
    this.dragging = active;
    if (active) {
      this.idleTimer = 0;
      this.yarnTarget = null;
      this.transientClip = null;
      this.setClip('stretch');
    }
  }

  setLoading(active: boolean): void {
    this.loadingActive = active;
    if (active) {
      this.idleTimer = 0;
      this.yarnTarget = null;
      this.transientClip = null;
      this.setClip('loading');
    } else if (this.clip === 'loading') {
      this.setClip('idle');
    }
  }

  isLoading(): boolean {
    return this.loadingActive;
  }

  triggerMeow(cfg: PetConfig): void {
    this.idleTimer = 0;
    this.triggerTransient('meow', CLIP_MAP.meow.durationSec);
    this.audio.playVoice(resolveSpecies(cfg.species, cfg.customColors));
  }

  goPlayWithYarn(yarnX: number, yarnY: number): void {
    this.loadingActive = false;
    this.transientClip = null;
    this.idleTimer = 0;
    this.yarnTarget = { x: yarnX + 36, y: yarnY + 4 };
    this.manualDemoAction = 'drag';
    this.manualDemoTimer = 3.2;
  }

  triggerDockAction(action: ActionId, cfg: PetConfig, yarnPos?: { x: number; y: number }): void {
    this.manualDemoAction = action;
    this.idleTimer = 0;
    this.yarnTarget = null;

    switch (action) {
      case 'move':
        this.loadingActive = false;
        this.transientClip = null;
        this.manualDemoTimer = 1.6;
        this.setClip('walk');
        break;
      case 'left':
        this.onLeftClick({ ...cfg, reactClicks: true });
        this.manualDemoTimer = 0.55;
        break;
      case 'right':
        this.onRightClick({ ...cfg, reactClicks: true });
        this.manualDemoTimer = 0.55;
        break;
      case 'both':
        this.onMiddleClick({ ...cfg, reactClicks: true });
        this.manualDemoTimer = 0.65;
        break;
      case 'drag':
        if (yarnPos) {
          this.goPlayWithYarn(yarnPos.x, yarnPos.y);
        } else {
          this.triggerTransient('stretch', 2.2);
          this.manualDemoTimer = 2.2;
        }
        break;
      case 'load':
        this.setLoading(!this.loadingActive);
        this.manualDemoAction = this.loadingActive ? 'load' : null;
        this.manualDemoTimer = 0;
        break;
      case 'scroll':
        this.onScroll({ ...cfg, reactScroll: true });
        this.manualDemoTimer = 0.85;
        break;
      case 'volume':
        this.triggerMeow(cfg);
        this.manualDemoTimer = 1.2;
        break;
      case 'gentle':
        this.triggerTransient('purr-turn', 2.6);
        this.audio.playPurr();
        this.manualDemoTimer = 2.6;
        break;
      case 'hard':
        this.triggerTransient('spin-fall', CLIP_MAP['spin-fall'].durationSec);
        this.audio.playDizzy();
        this.manualDemoTimer = CLIP_MAP['spin-fall'].durationSec;
        break;
      case 'rest':
        this.loadingActive = false;
        this.transientClip = null;
        this.idleTimer = cfg.idleSleepSec + 2.5;
        this.setClip('sleep');
        this.manualDemoTimer = 0;
        break;
    }
  }

  private triggerTransient(clip: ClipId, durationSec: number): void {
    this.transientClip = clip;
    this.transientRemaining = durationSec;
    this.setClip(clip);
  }

  private setClip(next: ClipId): void {
    if (this.clip !== next) {
      if (this.lastEvaluatedPose) {
        this.prevPose = this.lastEvaluatedPose;
        this.blendElapsed = 0;
      }
      this.clip = next;
      this.clipTime = 0;
    }
  }

  update(dt: number, cfg: PetConfig): void {
    const safeDt = clamp(dt, 0, 0.1);
    this.syncAudio(cfg);
    this.blendElapsed = Math.min(this.blendDuration, this.blendElapsed + safeDt);

    if (this.shakeCooldown > 0) {
      this.shakeCooldown = Math.max(0, this.shakeCooldown - safeDt);
    }
    if (this.manualDemoTimer > 0) {
      this.manualDemoTimer = Math.max(0, this.manualDemoTimer - safeDt);
      if (
        this.manualDemoTimer === 0 &&
        this.manualDemoAction !== 'load' &&
        this.manualDemoAction !== 'rest'
      ) {
        this.manualDemoAction = null;
        this.yarnTarget = null;
      }
    }

    // Target either auto-yarn-play location or pointer hotspot (front-paw contact point)
    const destX = this.yarnTarget ? this.yarnTarget.x : this.pointerX;
    const destY = this.yarnTarget ? this.yarnTarget.y : this.pointerY;

    const dx = destX - this.petX;
    const dy = destY - this.petY;
    const dist = Math.hypot(dx, dy);
    this.pointerGap = Math.hypot(this.pointerX - this.petX, this.pointerY - this.petY);

    const freezeMotion =
      this.transientClip === 'spin-fall' ||
      this.transientClip === 'meow' ||
      this.loadingActive;

    if (!freezeMotion && dist > 3) {
      const desiredYaw = Math.atan2(dy, dx);
      if (dist > 8) {
        this.yaw = lerpAngle(this.yaw, desiredYaw, clamp(safeDt * 13, 0, 1));
      }
      const baseSpeed = dist > 120 ? 580 : 280;
      const moveStep = Math.min(dist, baseSpeed * cfg.followSpeed * safeDt);
      this.petX += (dx / dist) * moveStep;
      this.petY += (dy / dist) * moveStep;
    } else if (this.dragging && dist > 2) {
      this.yaw = lerpAngle(this.yaw, Math.atan2(dy, dx), clamp(safeDt * 14, 0, 1));
      this.petX += dx * clamp(safeDt * 14, 0, 1);
      this.petY += dy * clamp(safeDt * 14, 0, 1);
    }

    // State priority selection matching audited cat-cursor-xi timings
    if (this.loadingActive) {
      this.setClip('loading');
    } else if (this.dragging) {
      this.setClip('stretch');
    } else if (this.yarnTarget && dist <= 18) {
      // Arrived at yarn ball -> face left toward yarn & bat/stretch!
      this.yaw = lerpAngle(this.yaw, Math.PI * 0.92, clamp(safeDt * 10, 0, 1));
      this.setClip('stretch');
    } else if (this.scrollTimer > 0) {
      this.scrollTimer = Math.max(0, this.scrollTimer - safeDt);
      this.setClip('roll');
    } else if (this.transientClip) {
      this.transientRemaining -= safeDt;
      this.setClip(this.transientClip);
      if (this.transientRemaining <= 0) {
        this.transientClip = null;
      }
    } else if (dist > 14) {
      this.idleTimer = 0;
      if (dist > 125) {
        this.setClip('run');
      } else {
        this.setClip('walk');
      }
    } else {
      // Stopped -> exact audited cadence:
      // 0..1.1s Idle (turns nicely toward front-down), 1.1..idleSleepSec Sit, then Lie down -> Sleep
      this.idleTimer += safeDt;
      const sitStart = 1.15;
      const lieStart = Math.max(sitStart + 0.6, cfg.idleSleepSec - 0.6);
      const sleepStart = lieStart + 0.85;

      if (this.idleTimer > 0.7 && this.idleTimer < 1.3) {
        this.yaw = lerpAngle(this.yaw, Math.PI * 0.36, clamp(safeDt * 5, 0, 1));
      }

      if (this.clip === 'sleep') {
        // Remain asleep until pointer moves
      } else if (this.idleTimer >= sleepStart) {
        this.setClip('sleep');
      } else if (this.idleTimer >= lieStart) {
        this.setClip('lie-down');
      } else if (this.idleTimer >= sitStart) {
        this.setClip('sit');
      } else if (this.manualDemoAction === 'move' && this.manualDemoTimer > 0) {
        this.setClip('walk');
      } else {
        this.setClip('idle');
      }
    }

    const meta = CLIP_MAP[this.clip];
    this.clipTime += safeDt;
    if (meta.loop) {
      this.clipTime = this.clipTime % meta.durationSec;
    } else {
      this.clipTime = Math.min(this.clipTime, meta.durationSec * 0.999);
    }
  }

  getPhase(): number {
    const meta = CLIP_MAP[this.clip];
    return clamp(this.clipTime / meta.durationSec, 0, 0.9999);
  }

  getPose(cfg: PetConfig): RigPose {
    const sp = resolveSpecies(cfg.species, cfg.customColors);
    const current = evaluatePose(this.clip, this.getPhase(), sp);
    if (this.prevPose && this.blendElapsed < this.blendDuration) {
      const alpha = this.blendElapsed / this.blendDuration;
      const blended = lerpRigPose(this.prevPose, current, alpha);
      this.lastEvaluatedPose = blended;
      return blended;
    }
    this.lastEvaluatedPose = current;
    return current;
  }

  getActiveAction(): ActionId {
    if (this.loadingActive) return 'load';
    if (this.dragging || this.yarnTarget || this.clip === 'stretch') return 'drag';
    if (this.clip === 'left-paw') return 'left';
    if (this.clip === 'right-paw') return 'right';
    if (this.clip === 'both-paws') return 'both';
    if (this.clip === 'roll') return 'scroll';
    if (this.clip === 'meow') return 'volume';
    if (this.clip === 'purr-turn') return 'gentle';
    if (this.clip === 'spin-fall') return 'hard';
    if (this.clip === 'sit' || this.clip === 'sleep' || this.clip === 'lie-down') return 'rest';
    return 'move';
  }
}
