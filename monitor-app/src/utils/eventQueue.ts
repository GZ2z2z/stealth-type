/** Serialize local writes so closing during a flush also persists the final session event. */
export class EventQueue<T> {
  private pending: T[] = [];
  private chain = Promise.resolve();
  private generation = 0;

  constructor(private readonly save: (batch: T[]) => Promise<void>) {}

  push(event: T) {
    this.pending.push(event);
  }

  /** Drop all queued events and prevent any in-flight flush loop from continuing. */
  discard() {
    this.generation += 1;
    this.pending.length = 0;
  }

  flush(): Promise<void> {
    const gen = this.generation;
    const write = this.chain.then(async () => {
      while (this.pending.length && this.generation === gen) {
        const batch = this.pending.slice(0, 1000);
        await this.save(batch);
        if (this.generation === gen) {
          this.pending.splice(0, batch.length);
        }
      }
    });
    // A failed batch stays at the front for the next attempt.
    this.chain = write.catch(() => {});
    return write;
  }
}
