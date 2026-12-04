<template>
  <footer class="login-signature">
    <svg width="36" height="36" viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <rect width="36" height="36" rx="8" fill="#1f4e79" />
      <path d="M8 23V11l8 12V11m5 0v12h8" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M9 28h18" stroke="#5cc4b8" stroke-width="2" stroke-linecap="round" />
    </svg>
    <p>Desarrollado por Neider Lizcano</p>
    <p>© 2026 · Todos los derechos reservados</p>
  </footer>
</template>

<style scoped>
.login-signature {
  display: grid;
  justify-items: center;
  gap: var(--gp-space-1);
  margin-top: clamp(1rem, 3vw, 1.75rem);
  padding-top: var(--gp-space-4);
  border-top: 1px solid var(--gp-line);
  color: var(--gp-text-muted);
  font-size: var(--gp-text-xs);
  line-height: 1.35;
  text-align: center;
}
.login-signature p { margin: 0; }
</style>
