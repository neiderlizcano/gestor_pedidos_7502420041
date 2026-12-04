// Token de la sesión actual junto a la cuenta a la que pertenece
export interface AccessCredential {
  readonly userId: string;
  readonly accessToken: string;
}

// Puerto hacia el proveedor de identidad: el token sale del adaptador solo para la petición
export interface AccessTokenProvider {
  // null si no hay sesión utilizable
  current(): Promise<AccessCredential | null>;
}
