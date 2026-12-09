# JARVIS for Android

A small native app that opens JARVIS's phone app (`/m`) full screen, with the
microphone for browser calls, spoken replies, file uploads, the back button and
staying signed in.

**Get the APK:** the `Android app (APK)` GitHub workflow builds it on every
change here and publishes it at
`https://github.com/harshavardhangowda525-spec/jarvis-ai-agent-/releases/latest/download/JARVIS.apk`.
Open that link on the phone, install, and sign in to JARVIS.

**Address:** it opens `https://jarvis-ai-agent-self.vercel.app/m` by default.
If JARVIS can't be reached it offers *Change address* (for example your own
deployment). The microphone needs an `https://` address.

**Build it yourself** (Android SDK + JDK 17): `gradle -p android-app assembleRelease -PjarvisUrl=https://…/m`.
