import { Bicycles, type PassengerPose } from './bicycles';
import type { Entity } from '../engine/ecs';

export type MotorbikeStoryState = 'approach' | 'request-stop' | 'boarding' | 'complete' | 'unavailable';

export interface MotorbikeStoryDebug {
  state: MotorbikeStoryState;
  stateSeconds: number;
  elapsed: number;
  passengerTransferred: boolean;
}

interface Transfer {
  entity: Entity;
  scale: number;
  from: PassengerPose;
  to: PassengerPose;
}

const THANH_HUNG_RIDE = 'thanh-hung-bike';
const NHANLE01_RIDE = 'nhanle01-motorbike';
const APPROACH_SECONDS = 4.2;
const STOP_SETTLE_SECONDS = 1.25;
const BOARD_SECONDS = 0.9;

/**
 * Small deterministic story beat: nhanle01 rides beside Thanh Hưng and cô Năm, cô Năm asks for a stop, then moves
 * from the bicycle's rear rack to the PKL motorbike. The rides remain in the normal fixed-step ECS ticker.
 */
export class MotorbikeRideStory {
  private state: MotorbikeStoryState;
  private stateSeconds = 0;
  private elapsed = 0;
  private transfer: Transfer | null = null;
  private passengerTransferred = false;
  private exhaustRevved = false;

  constructor(
    private readonly rides: Bicycles,
    private readonly onNotice: (message: string, seconds: number) => void = () => {},
  ) {
    this.state = rides.has(THANH_HUNG_RIDE) && rides.has(NHANLE01_RIDE) ? 'approach' : 'unavailable';
  }

  get currentState(): MotorbikeStoryState {
    return this.state;
  }

  debug(): MotorbikeStoryDebug {
    return {
      state: this.state,
      stateSeconds: Math.round(this.stateSeconds * 100) / 100,
      elapsed: Math.round(this.elapsed * 100) / 100,
      passengerTransferred: this.passengerTransferred,
    };
  }

  update(dt: number): void {
    if (this.state === 'complete' || this.state === 'unavailable') return;
    const step = Math.max(0, Number.isFinite(dt) ? dt : 0);
    this.elapsed += step;
    this.stateSeconds += step;

    if (this.state === 'approach' && !this.exhaustRevved && this.stateSeconds >= 2.25) {
      this.rides.revExhaust(NHANLE01_RIDE, 4);
      this.exhaustRevved = true;
    }

    if (this.state === 'approach' && this.stateSeconds >= APPROACH_SECONDS) {
      this.rides.setScriptedStop(THANH_HUNG_RIDE, true);
      this.rides.setScriptedStop(NHANLE01_RIDE, true);
      this.state = 'request-stop';
      this.stateSeconds = 0;
      this.onNotice('Cô Năm: “Thanh Hưng, dừng xe để cô qua xe nhanle01 nhé!”', 3.4);
      return;
    }

    if (this.state === 'request-stop' && this.stateSeconds >= STOP_SETTLE_SECONDS) {
      const passenger = this.rides.detachPassenger(THANH_HUNG_RIDE);
      const from = passenger ? this.rides.passengerPose(THANH_HUNG_RIDE, passenger.scale) : null;
      const to = passenger ? this.rides.passengerPose(NHANLE01_RIDE, passenger.scale) : null;
      if (!passenger || !from || !to) {
        this.state = 'unavailable';
        this.rides.setScriptedStop(THANH_HUNG_RIDE, false);
        this.rides.setScriptedStop(NHANLE01_RIDE, false);
        return;
      }
      this.transfer = { entity: passenger.entity, scale: passenger.scale, from, to };
      this.state = 'boarding';
      this.stateSeconds = 0;
      this.onNotice('Cô Năm xuống xe, bước sang chiếc motor của nhanle01.', 2.8);
      return;
    }

    if (this.state === 'boarding' && this.transfer) {
      const t = Math.min(1, this.stateSeconds / BOARD_SECONDS);
      const eased = t * t * (3 - 2 * t);
      this.rides.placePassenger(this.transfer.entity, {
        x: this.transfer.from.x + (this.transfer.to.x - this.transfer.from.x) * eased,
        y: this.transfer.from.y + (this.transfer.to.y - this.transfer.from.y) * eased + Math.sin(Math.PI * eased) * 0.18,
        z: this.transfer.from.z + (this.transfer.to.z - this.transfer.from.z) * eased,
        rotY: this.transfer.from.rotY + (this.transfer.to.rotY - this.transfer.from.rotY) * eased,
      }, this.transfer.scale);
      if (t >= 1) {
        this.rides.mountPassenger(NHANLE01_RIDE, this.transfer.entity, this.transfer.scale);
        this.rides.setScriptedStop(THANH_HUNG_RIDE, false);
        this.rides.setFastSpeed(NHANLE01_RIDE);
        this.rides.revExhaust(NHANLE01_RIDE, 3);
        this.rides.setScriptedStop(NHANLE01_RIDE, false);
        this.passengerTransferred = true;
        this.transfer = null;
        this.state = 'complete';
        this.stateSeconds = 0;
        this.onNotice('Cô Năm đã chuyển sang xe nhanle01; mô tô nẹt pô, chạy vượt lên!', 3.2);
      }
    }
  }
}
