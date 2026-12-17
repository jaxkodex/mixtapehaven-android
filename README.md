# Mixtape Haven

A modern Android music player application built with Kotlin and Jetpack Compose, featuring a beautiful Material 3 design system.

## Overview

Mixtape Haven is a native Android music streaming application that provides a seamless music listening experience with an intuitive interface and powerful playback capabilities.

## Features

- **Music Playback** - High-quality audio playback powered by Media3 ExoPlayer
- **Library Management** - Browse your music by songs, albums, and artists
- **Now Playing** - Full-featured now playing screen with playback controls
- **Material 3 Design** - Modern UI following Material Design 3 guidelines
- **Background Playback** - Continue listening while using other apps
- **Network Integration** - Stream music from remote sources

## Screenshots

_Coming soon_

## Tech Stack

### Architecture & UI
- **Language:** Kotlin
- **UI Framework:** Jetpack Compose
- **Design System:** Material 3
- **Architecture Pattern:** MVVM (Model-View-ViewModel)
- **Navigation:** Jetpack Navigation Compose

### Key Libraries
- **Media Playback:** AndroidX Media3 (ExoPlayer)
- **Networking:** Retrofit 3.0 + OkHttp 5.3
- **Serialization:** Kotlinx Serialization
- **Image Loading:** Coil 2.7
- **Data Storage:** DataStore Preferences
- **Dependency Injection:** Manual DI

### Development
- **Min SDK:** 33 (Android 13)
- **Target SDK:** 36
- **Compile SDK:** 36
- **Java Version:** 11
- **Build System:** Gradle (Kotlin DSL)

## Requirements

- Android Studio Ladybug | 2024.2.1 or newer
- Android SDK 36
- JDK 11 or higher
- Android device or emulator running Android 13 (API 33) or higher

## Getting Started

### Clone the Repository

```bash
git clone https://github.com/yourusername/mixtapehaven-android.git
cd mixtapehaven-android
```

### Open in Android Studio

1. Open Android Studio
2. Select **File > Open**
3. Navigate to the cloned repository
4. Click **OK**

### Build the Project

```bash
./gradlew build
```

### Run the App

Connect an Android device or start an emulator, then:

```bash
./gradlew installDebug
```

Or use the **Run** button in Android Studio.

## Debug signing

By default Android Gradle Plugin signs debug builds with a keystore it generates per machine.
That means an APK built on your laptop and an APK downloaded from a CI run carry different
signatures, and Android refuses to install one over the other
(`INSTALL_FAILED_UPDATE_INCOMPATIBLE`) — you have to uninstall first and lose app data.

This project avoids that by pointing every debug build at one shared keystore. The keystore is
**not** committed (this repo is public); it lives in a GitHub Actions secret for CI and in a
local file on each machine.

### One-time: create the keystore

```bash
keytool -genkeypair -v \
  -keystore debug.keystore \
  -storepass android -keypass android \
  -alias androiddebugkey \
  -keyalg RSA -keysize 2048 -validity 10950 \
  -dname "CN=Android Debug,O=Android,C=US"
```

The standard debug credentials above are what the build assumes. If you use different ones, set
them via the `MIXTAPE_DEBUG_KEYSTORE_PASSWORD`, `MIXTAPE_DEBUG_KEY_ALIAS` and
`MIXTAPE_DEBUG_KEY_PASSWORD` environment variables (or the matching
`mixtape.debug.key*` Gradle properties), and add them as the `DEBUG_KEYSTORE_PASSWORD`,
`DEBUG_KEY_ALIAS` and `DEBUG_KEY_PASSWORD` repository secrets.

Keep a backup of this file somewhere safe. If it is lost, a replacement key produces a different
signature and everyone has to uninstall the app once.

### Local setup

Store the keystore outside the repository and point Gradle at it from
`~/.gradle/gradle.properties`:

```properties
mixtape.debug.keystore=/absolute/path/to/debug.keystore
```

An `MIXTAPE_DEBUG_KEYSTORE` environment variable works too and takes precedence. If neither is
set the build still works — it just falls back to the per-machine key and logs a warning, so
those APKs won't install over anyone else's.

### CI setup

Add the keystore as a repository secret named `DEBUG_KEYSTORE_BASE64`:

```bash
base64 -w0 debug.keystore   # macOS: base64 -i debug.keystore
```

Paste the output into **Settings → Secrets and variables → Actions → New repository secret**.
The workflow decodes it before building.

Note that pull requests from forks do not receive repository secrets, so their APKs fall back to
a throwaway key and won't install over a build from `main`. The workflow logs a notice when this
happens.

### Verifying which key signed an APK

```bash
$ANDROID_HOME/build-tools/<version>/apksigner verify --print-certs app-debug.apk
```

Two APKs are interchangeable when their `Signer #1 certificate SHA-256 digest` lines match.

## Release signing

Release builds use a separate keystore from the debug one, configured the same way — an
`MIXTAPE_RELEASE_KEYSTORE` environment variable or a `mixtape.release.keystore` Gradle property,
with `MIXTAPE_RELEASE_KEYSTORE_PASSWORD`, `MIXTAPE_RELEASE_KEY_ALIAS` and
`MIXTAPE_RELEASE_KEY_PASSWORD` for the credentials.

There is no fallback here. When no release keystore is configured the signing config is absent
and `assembleRelease` produces `app-release-unsigned.apk`, because F-Droid pins this app's
signing certificate (`AllowedAPKSigningKeys` in
[fdroiddata](https://gitlab.com/fdroid/fdroiddata)'s `metadata/pe.net.libre.mixtapehaven.yml`)
and Android refuses to install an update signed by a different key. Losing this keystore means
users must uninstall and reinstall, and F-Droid's metadata has to be updated.

For CI, add the keystore and its credentials as the `RELEASE_KEYSTORE_BASE64`,
`RELEASE_KEYSTORE_PASSWORD`, `RELEASE_KEY_ALIAS` and `RELEASE_KEY_PASSWORD` repository secrets,
the same way as the debug ones above.

## Google Play alpha releases

Every push to `main`, including a merged pull request, starts the `Google Play alpha` workflow.
Push runs wait 15 minutes to batch commits: a run skips its release if a newer commit is on
`main`. The latest run builds a signed Android App Bundle and submits a completed release to
the Play `alpha` track. Each push uses a runner during the wait, which counts toward Actions
usage where applicable. A manually dispatched run on `main` bypasses the wait. Play review,
managed publishing, or account requirements can still delay availability to testers.

Before the first run:

1. Create `pe.net.libre.mixtapehaven` in Play Console, complete the required app setup, and
   configure the `alpha` closed-testing track and testers. The Play Developer API requires an
   initial app artifact to have been uploaded through the console.
2. Enable the Google Play Android Developer API in a Google Cloud project and create a service
   account. Invite that service account in Play Console and grant it access to this app with
   permission to release to testing tracks and, once approved for production, production
   releases.
3. Create a JSON key for the service account and add its full contents as the GitHub Actions
   repository secret `PLAY_SERVICE_ACCOUNT_JSON`. Keep the key out of the repository.
4. Configure the four `RELEASE_*` signing secrets described above. The workflow verifies the
   existing release certificate; this key must also be accepted by Play as the app's upload key.

The workflow reads the current Play bundles, APKs, and tracks and picks a version code greater
than all of them and the source version. It passes that code only to the Play build; ordinary
and tagged builds retain the literal source version used by F-Droid. Play version codes cannot
be reused, so promote an existing alpha bundle with the production workflow below rather than
uploading a tagged/F-Droid build. If distributing a later F-Droid build as an update to an
alpha installation, its code and signing certificate must also be compatible with that
installation. Play's edit API reports current artifacts; if an older,
no-longer-current upload has already used the selected code, set the repository variable
`PLAY_VERSION_CODE_FLOOR` to the highest previously used code and rerun the workflow.

Play edits are serialized across the alpha and production workflows to avoid conflicting
edits. A run checks that its commit is still the tip of `main` both before building and
immediately before uploading. A push after the
final check can still result in a separate release; the wait batches close-together changes but
does not enforce a fixed release schedule. Play Console changes or other upload tools can also
invalidate an edit. If a run fails, check the Actions log and rerun the latest commit after
fixing the problem. Older commits are skipped rather than published as newer alpha versions.

## Google Play production releases

The `Google Play production` workflow promotes an existing completed `alpha` bundle. It does
not build, sign, or upload a new artifact: the version code, upload, and signing certificate
testers already ran are exactly what reaches production.

Before the first promotion:

1. Grant the Play service account permission to release to the production track as well as
   testing tracks.
2. In **Settings → Environments**, create an environment named `production`, add required
   reviewers, and restrict deployment branches to `main`. The workflow job targets this
   environment, so publication waits for a reviewer. It also requires typing `promote` into
   the dispatch form.

To promote:

1. Run **Actions → Google Play production → Run workflow** on `main`.
2. Leave `version_code` blank to promote the newest completed alpha release, or enter a
   specific Play version code that is currently on the completed alpha track. The workflow
   refuses codes that are not completed alpha bundles or are already in production.
3. Choose `rollout_percent` (1–100, default 100). A value below 100 starts or expands a staged
   rollout; rerun with a higher percentage or 100 to complete it. The workflow refuses to
   decrease a rollout already in progress.
4. Optionally set `release_notes` for Play's en-US "What's new".

The workflow checks the alpha track, verifies the version code is an uploaded bundle, updates
the production track, and commits the Play edit. It is safe to rerun: a fully released version
is reported as already complete without changing Play. Play review, managed publishing, or
account requirements can still delay availability. It reuses `PLAY_SERVICE_ACCOUNT_JSON`; no
signing secrets are needed because nothing is built.

Play bundles use the synthetic version code chosen by the alpha workflow, not the literal
`versionCode` in `app/build.gradle.kts` used by tagged/F-Droid releases. Promote from `alpha`
so production stays compatible with Play's version-code history.

## Cutting a release

1. Bump `versionCode` and `versionName` in `app/build.gradle.kts`. Both are literal values on
   purpose: F-Droid rebuilds the app from source at the release tag and compares the result to
   the published APK. The Play-only version override is not used by the tagged release workflow.
2. Add the release notes as `fastlane/metadata/android/en-US/changelogs/<versionCode>.txt`.
   F-Droid displays this file as the changelog.
3. Merge that to `main`, then tag it and push the tag:

   ```bash
   git tag v1.1
   git push origin v1.1
   ```

The `Release` workflow then builds the signed APK, verifies that its version matches the tag and
that it carries the expected signing certificate, and publishes it to the GitHub release as
`app-release.apk` — the exact filename F-Droid downloads.

Finally, update `metadata/pe.net.libre.mixtapehaven.yml` in fdroiddata with the new
`versionName`, `versionCode`, `CurrentVersion` and `CurrentVersionCode`, and point the build at
the tag (`commit: v1.1`) rather than a raw commit hash.

## Build Commands

### Testing

```bash
# Run unit tests
./gradlew test

# Run instrumented tests (requires device/emulator)
./gradlew connectedAndroidTest

# Run specific test
./gradlew test --tests pe.net.libre.mixtapehaven.ExampleUnitTest
```

### Code Quality

```bash
# Run lint checks
./gradlew lint

# Clean build
./gradlew clean
```

## Project Structure

```
app/
├── src/
│   ├── main/
│   │   ├── java/pe/net/libre/mixtapehaven/
│   │   │   ├── data/              # Data layer (repositories, services)
│   │   │   │   └── playback/      # Media playback service
│   │   │   ├── ui/                # UI layer
│   │   │   │   ├── theme/         # Theme configuration
│   │   │   │   ├── navigation/    # Navigation setup
│   │   │   │   ├── home/          # Home screen & components
│   │   │   │   ├── nowplaying/    # Now playing screen
│   │   │   │   ├── onboarding/    # Onboarding flow
│   │   │   │   └── troubleshoot/  # Troubleshooting screen
│   │   │   └── MainActivity.kt    # App entry point
│   │   └── res/                   # Resources (layouts, strings, etc.)
│   ├── test/                      # Unit tests
│   └── androidTest/               # Instrumented tests
└── build.gradle.kts               # App-level build configuration

gradle/
└── libs.versions.toml             # Version catalog for dependencies

CLAUDE.md                          # Project guidance for Claude Code
README.md                          # This file
```

## Architecture

Mixtape Haven follows modern Android development practices:

### UI Layer
- **Jetpack Compose** for declarative UI
- **Material 3** components and theming
- **ViewModels** for UI state management
- **Navigation Compose** for app navigation

### Data Layer
- **Retrofit** for network requests
- **DataStore** for local preferences
- **Media3 ExoPlayer** for audio playback
- **MediaPlaybackService** for background playback

### Design Patterns
- Single Activity architecture
- Unidirectional data flow
- Repository pattern (where applicable)
- Separation of concerns

## Permissions

The app requires the following permissions:
- `INTERNET` - Stream music from remote sources
- `ACCESS_NETWORK_STATE` - Check network connectivity
- `FOREGROUND_SERVICE` - Background music playback
- `FOREGROUND_SERVICE_MEDIA_PLAYBACK` - Media playback notifications
- `POST_NOTIFICATIONS` - Display playback notifications
- `WAKE_LOCK` - Keep device awake during playback

## Contributing

Contributions are welcome! Please follow these guidelines:

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

### Code Style
- Follow [Kotlin coding conventions](https://kotlinlang.org/docs/coding-conventions.html)
- Use meaningful variable and function names
- Write unit tests for new features
- Keep Compose components small and focused

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## Acknowledgments

- Built with [Jetpack Compose](https://developer.android.com/jetpack/compose)
- Media playback powered by [Media3 ExoPlayer](https://developer.android.com/media/media3)
- Networking with [Retrofit](https://square.github.io/retrofit/)
- Image loading with [Coil](https://coil-kt.github.io/coil/)

## Support

For issues, questions, or suggestions, please [open an issue](https://github.com/yourusername/mixtapehaven-android/issues) on GitHub.

---

Made with ❤️ using Kotlin and Jetpack Compose
