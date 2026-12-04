/**
 * Perfil propio gestionado por la API REST (tabla public.usuarios). Es distinto de la cuenta de
 * Supabase Auth: la contraseña y la sesión pertenecen a Auth; el perfil solo guarda estos datos.
 * El identificador coincide con el de la cuenta de Auth y el correo lo fija el servidor al crear
 * el perfil (a partir del JWT); ninguno de los dos se puede editar.
 */
export interface UserProfile {
  readonly id: string;
  readonly username: string;
  readonly nombre: string;
  readonly email: string;
}

// Lista cerrada de datos editables que admite la API (POST /usuarios y PUT /usuarios/me)
export interface ProfileData {
  readonly username: string;
  readonly nombre: string;
}
