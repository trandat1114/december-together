export type AllocationKind = 'buffer' | 'texture' | 'other';

export interface AllocationRecord {
  readonly id: number;
  readonly label: string;
  readonly kind: AllocationKind;
  readonly bytes: number;
}

/**
 * Engine-tracked allocation accounting. This is an estimate, not VRAM usage:
 * callers explicitly tell the profiler about resources they create.
 */
export class AllocationTracker {
  private nextId = 1;
  private readonly records = new Map<number, AllocationRecord>();

  track(bytes: number, label: string, kind: AllocationKind = 'other'): number {
    if (!Number.isFinite(bytes) || bytes < 0) throw new Error('Allocation bytes must be a finite non-negative number.');
    const id = this.nextId++;
    this.records.set(id, { id, label, kind, bytes: Math.ceil(bytes) });
    return id;
  }

  trackBuffer(bytes: number, label: string): number {
    return this.track(bytes, label, 'buffer');
  }

  trackTexture(bytes: number, label: string): number {
    return this.track(bytes, label, 'texture');
  }

  release(id: number): void {
    this.records.delete(id);
  }

  get allocatedBytesEstimate(): number {
    let total = 0;
    for (const record of this.records.values()) total += record.bytes;
    return total;
  }

  snapshot(): AllocationRecord[] {
    return [...this.records.values()];
  }

  clear(): void {
    this.records.clear();
  }
}

