# Google sign-in

The login and registration pages offer Google OAuth through the existing shared Supabase client. The existing AuthProvider verifies the resulting session, loads the public profile and preserves household isolation. First-time Google sign-in creates a Supabase account; it does not require choosing a separate Homi password. Household membership is still required.

## Required dashboard setup (not performed by this change)

1. Create a Google Cloud OAuth client of type **Web application** and configure the consent screen. While the consent screen is in testing, add permitted test users.
2. In Supabase Authentication → Sign In / Providers → Google, obtain the displayed callback URL. Add that exact URL as an authorized redirect URI in the Google OAuth client. This is the Supabase callback, not the Homi app callback.
3. Enter the Google client ID and client secret in the Supabase Google provider settings and enable the provider. Never put the client secret in Vite environment variables, source code or chat.
4. In Supabase Authentication → URL Configuration, allow the exact app callback `http://127.0.0.1:5183/auth/callback?provider=google`. Add separately used localhost and production HTTPS callbacks explicitly. Set the production Site URL appropriately.
5. Reload Homi and choose Continue with Google in a normal browser. Verify consent, successful callback, public profile creation, household setup for new users, existing memberships for returning users, cancellation and logout. Do not create fixtures automatically.

Read-only public Auth settings inspection on 7 December 2026 reported Google disabled. No provider settings, SQL, migrations or hosted accounts were modified. Mocked tests verify SDK arguments, missing configuration, errors, retry and duplicate-click handling; live Google consent/session creation remains unverified until configuration is complete.

The existing browser-only implicit-flow callback is reused; OAuth initiation alone is never treated as an authenticated session. The callback removes sensitive URL parameters from browser history. Google consent returns to the same browser/origin; do not switch localhost hostnames mid-flow.

Official references: https://supabase.com/docs/guides/auth/social-sign-in/auth-google and https://supabase.com/docs/guides/auth/redirect-urls.
