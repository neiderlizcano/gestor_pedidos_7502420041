import type { InspectableSessionStore, StoredItem } from '../../domain/ports/out/SessionStore';

// Navegador: la sesión vive solo mientras la pestaña está abierta.
// No se usa localStorage ni sessionStorage para no dejar tokens en el perfil del navegador.
export class MemorySessionStore implements InspectableSessionStore {
  private readonly items = new Map<string, string>();

  async getItem(key: string): Promise<string | null> {
    return this.items.get(key) ?? null;
  }

  // En memoria no hay corrupción posible: presente o ausente
  async readItem(key: string): Promise<StoredItem> {
    const value = this.items.get(key);
    return value === undefined ? { state: 'absent' } : { state: 'present', value };
  }

  async setItem(key: string, value: string): Promise<void> {
    this.items.set(key, value);
  }

  async removeItem(key: string): Promise<void> {
    this.items.delete(key);
  }
}
