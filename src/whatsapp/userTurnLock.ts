/**
 * Lock secuencial por número de teléfono (`phoneNumber`):
 * - Usuarios distintos corren 100 % en paralelo.
 * - Turnos consecutivos del MISMO usuario se ejecutan estrictamente en orden FIFO
 *   para evitar condiciones de carrera sobre RF-05, cuotas o historial de conversación.
 */
export class PerUserTurnLock {
  private readonly tails = new Map<string, Promise<void>>();

  async runExclusive<T>(phoneNumber: string, task: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(phoneNumber) ?? Promise.resolve();

    let releaseCurrent!: () => void;
    const current = new Promise<void>((resolve) => {
      releaseCurrent = resolve;
    });

    const chained = previous.then(() => current);
    this.tails.set(phoneNumber, chained);

    await previous;
    try {
      return await task();
    } finally {
      releaseCurrent();
      if (this.tails.get(phoneNumber) === chained) {
        this.tails.delete(phoneNumber);
      }
    }
  }

  getActiveLockCount(): number {
    return this.tails.size;
  }
}
