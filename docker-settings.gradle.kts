// Build-only settings for the Render Docker image.
//
// The root settings.gradle.kts also includes the Android ":app" module, whose
// com.android.application plugin requires the Android SDK (compileSdk 35). That
// SDK is not available inside Render's Docker build, so configuring the full
// project fails. This settings file scopes the build to the backend module only,
// letting `gradle :backend:installDist` run without the Android toolchain.
//
// It is only used by backend/Dockerfile and is not part of normal development.

pluginManagement {
    repositories {
        mavenCentral()
        gradlePluginPortal()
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
