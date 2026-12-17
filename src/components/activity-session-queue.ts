/** Browser evidence stays bound to the identity present when it occurred. */
export class ActivitySessionQueue<T> {
  private userId: string | null = null;
  private generation = 0;
  private events: T[] = [];

  setIdentity(userId: string | null) {
    if (userId === this.userId) return;
    this.userId = userId;
    this.generation += 1;
    this.events = [];
  }

  enqueue(event: T) {
    if (this.userId) this.events = [...this.events, event].slice(-100);
    return this.events.length;
  }

  take(size: number) {
    if (!this.userId || !this.events.length) return null;
    return {
      userId: this.userId,
      generation: this.generation,
      events: this.events.splice(0, size),
    };
  }

  isCurrent(batch: { userId: string; generation: number }, sessionUserId: string | null) {
    return (
      sessionUserId === batch.userId &&
      this.userId === batch.userId &&
      this.generation === batch.generation
    );
  }
}
