export function browserTestEnv(origin) {
  return {
    FOLIO_PUBLIC_ORIGIN: origin,
    VITE_GOOGLE_CLIENT_ID: 'folio-browser-test.apps.googleusercontent.com',
    GITHUB_APP_SLUG: '',
    GITHUB_APP_CLIENT_ID: '',
    GITHUB_APP_CLIENT_SECRET: '',
    CLOUDFLARE_OAUTH_CLIENT_ID: '',
    CLOUDFLARE_OAUTH_CLIENT_SECRET: '',
  }
}
