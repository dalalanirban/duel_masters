// Build-only settings for the Render Docker image.
//
// The root settings.gradle.kts also includes the Android ":app" module, whose
// com.android.application plugin requires the Android SDK (compileSdk 35). That
// SDK is not available inside Render's Docker build, so configuring the full
// project fails. This settings file scopes the build to the backend module only,
// letting `gradle :backend:installDist` run without the Android toolchain.
//
// IMPORTANT: plugin versions are declared here explicitly. When Gradle runs with
// --settings-file docker-settings.gradle.kts, THIS is the only settings file it
// reads, so the plugin version declarations that the root build relies on are
// absent. Without them, `id("org.jetbrains.kotlin.jvm")` (no version) cannot be
// resolved and the build fails with "Plugin ... was not found in any of the
// following sources".
//
// It is only used by backend/Dockerfile and is not part of normal development.

pluginManagement {
    repositories {
        mavenCentral()
        gradlePluginPortal()
    }
    plugins {
        id("org.jetbrains.kotlin.jvm") version "2.0.21"
        id("io.ktor.plugin") version "3.0.3"
        id("org.jetbrains.kotlin.plugin.serialization") version "2.0.21"
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        mavenCentral()
    }
}

rootProject.name = "duel-masters-backend"
include(":backend")
