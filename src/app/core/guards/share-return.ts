const key = 'telestore.shareReturn';

// The OAuth round trip leaves the SPA. Keep the link in this tab and never pass it to the provider.
export function rememberShare(path: string) {
  try {
    sessionStorage.setItem(key, JSON.stringify({ path, expires: Date.now() + 15 * 60_000 }));
  } catch {
    // Sign-in still works when storage is blocked.
  }
}

export function afterSignIn(): string {
  try {
    const saved = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    const destination = saved && JSON.parse(saved);
    if (
      destination?.expires > Date.now() &&
      typeof destination.path === 'string' &&
      /^\/(drive\/shared|share#[\w-]{43})$/.test(destination.path)
    )
      return destination.path;
  } catch {
    // A missing or invalid destination returns to My Drive.
  }
  return '/drive/my-drive';
}
