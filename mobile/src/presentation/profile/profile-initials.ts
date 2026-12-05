import type { UserProfile } from '../../domain/model/UserProfile';

export function profileInitials(profile: Pick<UserProfile, 'nombre' | 'username'>): string {
  const words = profile.nombre.trim().split(/\s+/u).filter(Boolean);
  const parts = words.length > 1 ? [words[0], words.at(-1)!] : [words[0] ?? profile.username.trim()];
  return parts.map((part) => Array.from(part.normalize('NFC'))[0]?.toLocaleUpperCase('es') ?? '').join('');
}
