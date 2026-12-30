import type { ActionName, ControlSettings } from './Settings';
import { PHYSICS } from '../config/physics';
import { clamp, moveToward } from './math';

export interface TouchState {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: number;
  nitro: number;
}

export interface InputFrame {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: number;
  /** 0..1 nitro request (KeyN, gamepad B / Circle, touch NITRO button). */
  nitro: number;
  shiftUp: boolean;
  shiftDown: boolean;
  source: 'keyboard' | 'gamepad' | 'touch';
  pointerDX: number;
  pointerDY: number;
  wheel: number;
  gamepadConnected: boolean;
  vibrate: boolean;
}

const TRACKED_KEYS = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight',
]);

export class InputManager {
  private readonly keys = new Set<string>();
  private readonly latched = new Set<ActionName>();
  private readonly bindings: () => ControlSettings;
  private steer = 0;
  private touch: TouchState = { throttle: 0, brake: 0, steer: 0, handbrake: 0, nitro: 0 };
  private touchActive = false;
  private pointerDX = 0;
  private pointerDY = 0;
  private wheelDelta = 0;
  private dragging = false;
  private lastPX = 0;
  private lastPY = 0;
  private gamepadPrev: boolean[] = [];
  private gamepadCameraLatched = false;
  private gamepadPauseLatched = false;
  private gamepadResetLatched = false;
  private gamepadShiftUpLatched = false;
  private gamepadShiftDownLatched = false;
  private enabled = true;
  private readonly target: HTMLElement | Window;
  private usingTouch = false;
  private gamepadSource = false;
  private keyboardSource = false;
  private vibrationEnabled = true;
  private jolt = 0;

  constructor(controls: () => ControlSettings, target: HTMLElement | Window = window) {
    this.bindings = controls;
    this.target = target;
  }

  attach(canvas: HTMLElement): void {
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
  }

  detach(canvas: HTMLElement): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    canvas.removeEventListener('wheel', this.onWheel);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.keys.clear();
      this.steer = 0;
    }
  }

  setTouch(t: TouchState, active: boolean): void {
    this.touch = t;
    this.touchActive = active;
    if (active) this.usingTouch = true;
  }

  /** Gamepad rumble on collisions. */
  vibrate(strength: number): void {
    if (!this.vibrationEnabled) return;
    try {
      const pads = navigator.getGamepads?.() ?? [];
      for (const gp of pads) {
        if (!gp) continue;
        const act = (gp as unknown as { vibrationActuator?: { playEffect?: (type: string, opts: object) => Promise<unknown> } }).vibrationActuator;
        if (act?.playEffect) {
          void act.playEffect('dual-rumble', {
            duration: 180, strongMagnitude: clamp(strength, 0, 1), weakMagnitude: clamp(strength * 0.5, 0, 1),
          }).catch(() => undefined);
        }
      }
    } catch {
      // Gamepad vibration is optional.
    }
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.repeat) return;
    const b = this.bindings().bindings;
    if (!this.enabled) {
      // Pause (Esc) must still work while paused so the player can resume with the keyboard.
      if (b.pause === e.code) this.latched.add('pause');
      return;
    }
    const tag = (e.target as HTMLElement | null)?.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    if (!typing && (TRACKED_KEYS.has(e.code) || e.code.startsWith('Arrow'))) e.preventDefault();
    if (typing) return;
    this.keys.add(e.code);
    this.keyboardSource = true;
    for (const action of Object.keys(b) as ActionName[]) {
      if (b[action] === e.code) this.latched.add(action);
    }
    // Fixed secondary bindings.
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      const map: Record<string, ActionName> = { ArrowUp: 'throttle', ArrowDown: 'brake', ArrowLeft: 'left', ArrowRight: 'right' };
      this.latched.add(map[e.code]);
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onBlur = (): void => {
    this.keys.clear();
    this.dragging = false;
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button === 0) {
      this.dragging = true;
      this.lastPX = e.clientX;
      this.lastPY = e.clientY;
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.dragging) return;
    this.pointerDX += e.clientX - this.lastPX;
    this.pointerDY += e.clientY - this.lastPY;
    this.lastPX = e.clientX;
    this.lastPY = e.clientY;
  };

  private onPointerUp = (): void => {
    this.dragging = false;
  };

  private onWheel = (e: WheelEvent): void => {
    this.wheelDelta += e.deltaY;
  };

  private isDown(code: string): boolean {
    return this.keys.has(code);
  }

  private actionDown(action: ActionName): boolean {
    const code = this.bindings().bindings[action];
    if (code && this.isDown(code)) return true;
    // Hard-wired alternates.
    if (action === 'throttle' && this.isDown('ArrowUp')) return true;
    if (action === 'brake' && this.isDown('ArrowDown')) return true;
    if (action === 'left' && this.isDown('ArrowLeft')) return true;
    if (action === 'right' && this.isDown('ArrowRight')) return true;
    if (action === 'shiftUp' && (this.isDown('ShiftRight') || this.isDown('KeyE'))) return true;
    if (action === 'shiftDown' && (this.isDown('ControlRight') || this.isDown('KeyQ'))) return true;
    return false;
  }

  /** Consume a latched one-shot action (camera, reset, pause, lights, fog lights, wipers). Also checks gamepad. */
  consume(action: 'camera' | 'reset' | 'pause' | 'lights' | 'fogLights' | 'wipers'): boolean {
    let got = false;
    if (this.latched.has(action)) {
      got = true;
      this.latched.delete(action);
    }
    if (action === 'camera' && this.gamepadCameraLatched) { got = true; this.gamepadCameraLatched = false; }
    if (action === 'pause' && this.gamepadPauseLatched) { got = true; this.gamepadPauseLatched = false; }
    if (action === 'reset' && this.gamepadResetLatched) { got = true; this.gamepadResetLatched = false; }
    return got;
  }

  consumeShiftUp(): boolean {
    if (this.latched.has('shiftUp')) { this.latched.delete('shiftUp'); return true; }
    // Manual gearbox: also trigger once per key press (edge detections via latch only for keydown).
    void this.gamepadShiftUpLatched;
    return false;
  }

  consumeShiftUpEdge(): boolean {
    const v = this.consumeShiftUp();
    const gp = this.gamepadShiftUpLatched;
    this.gamepadShiftUpLatched = false;
    return v || gp;
  }

  consumeShiftDownEdge(): boolean {
    let v = false;
    if (this.latched.has('shiftDown')) { this.latched.delete('shiftDown'); v = true; }
    const gp = this.gamepadShiftDownLatched;
    this.gamepadShiftDownLatched = false;
    return v || gp;
  }

  consumeVibrate(): number {
    const v = this.jolt;
    this.jolt = 0;
    return v;
  }

  update(dt: number): InputFrame {
    const ctrl = this.bindings();
    this.vibrationEnabled = ctrl.vibration;
    let throttle = 0, brake = 0, rawSteer = 0, handbrake = 0;
    let nitro = 0;
    let gpConnected = false;
    let touchUsed = false;
    let gamepadUsed = false;

    // One-shot pad buttons are polled even while driving input is disabled, so Start can resume
    // from the pause menu (and X / Y / bumpers still latch cleanly on a pad).
    try {
      const pads = navigator.getGamepads?.() ?? [];
      for (const gp of pads) {
        if (!gp || !gp.connected) continue;
        gpConnected = true;
        const edge = (idx: number): boolean => {
          const now = gp.buttons[idx]?.pressed ?? false;
          const res = now && !(this.gamepadPrev[idx] ?? false);
          this.gamepadPrev[idx] = now;
          return res;
        };
        if (edge(3)) this.gamepadCameraLatched = true; // Y / triangle
        if (edge(2)) this.gamepadResetLatched = true; // X / square
        if (edge(9)) this.gamepadPauseLatched = true; // Start
        if (edge(5)) this.gamepadShiftUpLatched = true; // RB
        if (edge(4)) this.gamepadShiftDownLatched = true; // LB
      }
    } catch {
      // Gamepad API absent
    }

    if (this.enabled) {
      // keyboard
      if (this.actionDown('throttle')) throttle = 1;
      if (this.actionDown('brake')) brake = 1;
      if (this.actionDown('left')) rawSteer += 1;
      if (this.actionDown('right')) rawSteer -= 1;
      if (this.actionDown('handbrake')) handbrake = 1;
      if (this.actionDown('nitro')) nitro = 1;

      // gamepad
      try {
        const pads = navigator.getGamepads?.() ?? [];
        for (const gp of pads) {
          if (!gp || !gp.connected) continue;
          gpConnected = true;
          const ax = gp.axes[0] ?? 0;
          const dz = Math.max(0.12, ctrl.steeringDeadzone);
          const gSteer = Math.abs(ax) > dz ? (Math.abs(ax) - dz) / (1 - dz) * Math.sign(ax) : 0;
          const rt = gp.buttons[7]?.value ?? 0;
          const lt = gp.buttons[6]?.value ?? 0;
          const aBtn = gp.buttons[0]?.pressed ?? false;
          const up = gp.buttons[12]?.pressed ?? false;
          const down = gp.buttons[13]?.pressed ?? false;
          const left = gp.buttons[14]?.pressed ?? false;
          const right = gp.buttons[15]?.pressed ?? false;
          if (Math.abs(gSteer) > 0.01 || rt > 0.02 || lt > 0.02 || aBtn || up || down || left || right) {
            gamepadUsed = true;
            rawSteer = clamp(rawSteer - gSteer, -1, 1);
            throttle = Math.max(throttle, rt, up ? 1 : 0);
            brake = Math.max(brake, lt, down ? 1 : 0);
            if (left) rawSteer = Math.max(rawSteer, 1);
            if (right) rawSteer = Math.min(rawSteer, -1);
            if (aBtn) handbrake = 1;
            if (gp.buttons[1]?.pressed) nitro = 1; // B / Circle
          }
          // Digital buttons the keyboard does not cover are tracked here.
          const edge = (idx: number, prev: boolean): boolean => {
            const now = gp.buttons[idx]?.pressed ?? false;
            const res = now && !prev;
            this.gamepadPrev[idx] = now;
            return res;
          };
          if (edge(3, this.gamepadPrev[3] ?? false)) this.gamepadCameraLatched = true; // Y / triangle
          if (edge(2, this.gamepadPrev[2] ?? false)) this.gamepadResetLatched = true; // X / square
          if (edge(9, this.gamepadPrev[9] ?? false)) this.gamepadPauseLatched = true; // Start
          if (edge(5, this.gamepadPrev[5] ?? false)) this.gamepadShiftUpLatched = true; // RB
          if (edge(4, this.gamepadPrev[4] ?? false)) this.gamepadShiftDownLatched = true; // LB
        }
      } catch {
        // Gamepad API absent
      }

      // touch
      if (this.touchActive && (this.touch.throttle > 0 || this.touch.brake > 0 || Math.abs(this.touch.steer) > 0 || this.touch.handbrake > 0 || this.touch.nitro > 0)) {
        touchUsed = true;
        throttle = Math.max(throttle, this.touch.throttle);
        brake = Math.max(brake, this.touch.brake);
        if (Math.abs(this.touch.steer) > 0.01) rawSteer = clamp(rawSteer + this.touch.steer, -1, 1);
        handbrake = Math.max(handbrake, this.touch.handbrake);
        if (this.touch.nitro > 0) nitro = 1;
      }
    }

    const sens = ctrl.steeringSensitivity;
    const targetSteer = clamp(rawSteer * sens, -1, 1);
    // Analog inputs steer directly-ish; digital ramps.
    const analog = Math.abs(rawSteer) > 0.01 && (gamepadUsed && !this.actionDown('left') && !this.actionDown('right') && !touchUsed);
    if (analog) {
      this.steer = moveToward(this.steer, targetSteer, dt * 6.5);
    } else if (Math.abs(targetSteer) > 0.01) {
      this.steer = moveToward(this.steer, targetSteer, dt * PHYSICS.steerInputSpeed * (targetSteer * this.steer < 0 ? 1.8 : 1));
    } else {
      this.steer = moveToward(this.steer, 0, dt * PHYSICS.steerInputReturn);
    }

    if (gamepadUsed) this.gamepadSource = true;
    else if (this.keys.size > 0) this.keyboardSource = true;

    const source: InputFrame['source'] = touchUsed ? 'touch' : gamepadUsed ? 'gamepad' : 'keyboard';
    const frame: InputFrame = {
      throttle, brake, steer: this.steer, handbrake, nitro, shiftUp: false, shiftDown: false, source,
      pointerDX: this.pointerDX, pointerDY: this.pointerDY, wheel: this.wheelDelta, gamepadConnected: gpConnected, vibrate: false,
    };
    this.pointerDX = 0;
    this.pointerDY = 0;
    this.wheelDelta = 0;
    void this.usingTouch;
    void this.keyboardSource;
    void this.gamepadSource;
    return frame;
  }

  /** Clear per-frame latches that were not consumed. */
  endFrame(): void {
    // Camera/reset/pause latches persist until consumed because they are polled outside update().
  }

  reset(): void {
    this.steer = 0;
    this.latched.clear();
    this.gamepadCameraLatched = false;
    this.gamepadPauseLatched = false;
    this.gamepadResetLatched = false;
    this.gamepadShiftUpLatched = false;
    this.gamepadShiftDownLatched = false;
    this.pointerDX = 0;
    this.pointerDY = 0;
    this.wheelDelta = 0;
  }
}

export type { ControlSettings };
