/** Serialize local writes so closing during a flush also persists the final session event. */
export class EventQueue<T> {
  private pending: T[] = [];
  private chain = Promise.resolve();

  constructor(private readonly save: (batch: T[]) => Promise<void>) {}

  push(event: T) {
    this.pending.push(event);
  }

  flush(): Promise<void> {
    const write = this.chain.then(async () => {
      while (this.pending.length) {
        const batch = this.pending.slice(0, 1000);
        await this.save(batch);
        this.pending.splice(0, batch.length);
      }
    });
    // A failed batch stays at the front for the next attempt.
    this.chain = write.catch(() => {});
    return write;
  }
}
