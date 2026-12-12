import { describe, expect, it } from 'vitest';
import { PerUserTurnLock } from '../src/whatsapp/userTurnLock.js';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('PerUserTurnLock (Concurrencia Multi-Usuario WhatsApp)', () => {
  it('serializa en orden FIFO los turnos del mismo usuario sin solapamiento', async () => {
    const lock = new PerUserTurnLock();
    const events: string[] = [];

    const p1 = lock.runExclusive('51911111111', async () => {
      events.push('u1-start-1');
      await delay(40);
      events.push('u1-end-1');
      return 'r1';
    });

    const p2 = lock.runExclusive('51911111111', async () => {
      events.push('u1-start-2');
      await delay(10);
      events.push('u1-end-2');
      return 'r2';
    });

    const results = await Promise.all([p1, p2]);

    expect(results).toEqual(['r1', 'r2']);
    expect(events).toEqual(['u1-start-1', 'u1-end-1', 'u1-start-2', 'u1-end-2']);
    expect(lock.getActiveLockCount()).toBe(0);
  });

  it('procesa en paralelo a múltiples usuarios distintos sin bloquearse entre sí', async () => {
    const lock = new PerUserTurnLock();
    const started: string[] = [];
    const finished: string[] = [];

    const pSlowUserA = lock.runExclusive('51900000001', async () => {
      started.push('A');
      await delay(60);
      finished.push('A');
    });

    const pFastUserB = lock.runExclusive('51900000002', async () => {
      started.push('B');
      await delay(10);
      finished.push('B');
    });

    await Promise.all([pSlowUserA, pFastUserB]);

    // Ambos arrancan antes de terminar el primero y el usuario B rápido termina antes que A
    expect(started).toEqual(['A', 'B']);
    expect(finished).toEqual(['B', 'A']);
    expect(lock.getActiveLockCount()).toBe(0);
  });

  it('libera el lock correctamente si un turno falla para no bloquear mensajes futuros', async () => {
    const lock = new PerUserTurnLock();

    await expect(
      lock.runExclusive('51933333333', async () => {
        throw new Error('Error transitorio de red');
      })
    ).rejects.toThrow('Error transitorio de red');

    const nextResult = await lock.runExclusive('51933333333', async () => 'recuperado');
    expect(nextResult).toBe('recuperado');
    expect(lock.getActiveLockCount()).toBe(0);
  });
});
