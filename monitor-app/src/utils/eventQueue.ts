export const MAX_PENDING_EVENTS = 50_000;
const MAX_BATCH_SIZE = 1000;

/** Serialize local writes so closing during a flush also persists the final session event. */
export class EventQueue<T> {
  private pending: T[] = [];
  private chain = Promise.resolve();
  private inFlight: Promise<void> | null = null;
  private inFlightGen = -1;
  private generation = 0;

  constructor(private readonly save: (batch: T[]) => Promise<void>) {}

  push(event: T) {
    this.pending.push(event);
    if (this.pending.length > MAX_PENDING_EVENTS) {
      this.pending.splice(0, this.pending.length - MAX_PENDING_EVENTS);
    }
  }

  /** Drop all queued events and prevent any in-flight flush loop from continuing. */
  discard() {
    this.generation += 1;
    this.pending.length = 0;
    this.inFlight = null;
    this.inFlightGen = -1;
  }

  flush(): Promise<void> {
    const gen = this.generation;
    if (this.inFlight && this.inFlightGen === gen) {
      return this.inFlight;
    }
    if (this.pending.length === 0) {
      return this.chain;
    }
    let write!: Promise<void>;
    write = this.chain.then(async () => {
      try {
        while (this.pending.length && this.generation === gen) {
          const batch = this.pending.slice(0, MAX_BATCH_SIZE);
          await this.save(batch);
          if (this.generation === gen) {
            this.pending.splice(0, batch.length);
          }
        }
      } finally {
        if (this.inFlight === write) {
          this.inFlight = null;
          this.inFlightGen = -1;
        }
      }
    });
    this.inFlight = write;
    this.inFlightGen = gen;
    // A failed batch stays at the front for the next attempt.
    this.chain = write.catch(() => {});
    return write;
  }
}
