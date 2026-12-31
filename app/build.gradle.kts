plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

// Base URL for the Luma Skin Care backend.
// Debug default: Android emulator -> host machine (10.0.2.2).
// Physical device debug: ./gradlew :app:assembleDebug -PapiBaseUrl=http://<host-lan-ip>:5000/
// Release (HTTPS only, Render): ./gradlew :app:assembleRelease -PapiBaseUrl=https://<render-service>.onrender.com/
// The release default is the Render Blueprint service name. Change it with
// -PapiBaseUrl after the first Render deploy if the service URL is different.
val apiBaseUrl: String = (project.findProperty("apiBaseUrl") as String?)
    ?.trim()
    ?.takeIf { it.isNotEmpty() }
    ?: "http://10.0.2.2:5000/"

val releaseApiBaseUrl: String = (project.findProperty("apiBaseUrl") as String?)
    ?.trim()
    ?.takeIf { it.isNotEmpty() }
    ?: "https://luma-skin-care-api.onrender.com/"

if (!releaseApiBaseUrl.startsWith("https://")) {
    throw GradleException("Release builds need an HTTPS backend URL. Pass -PapiBaseUrl=https://<render-service>.onrender.com/")
}

android {
    namespace = "com.localskincare"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.localskincare"
        minSdk = 24
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"

        manifestPlaceholders["usesCleartextTraffic"] = "true"
        buildConfigField("String", "API_BASE_URL", "\"${apiBaseUrl.replace("\"", "\\\"")}\"")
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    buildTypes {
        getByName("debug") {
            isMinifyEnabled = false
        }
        getByName("release") {
            isMinifyEnabled = false
            manifestPlaceholders["usesCleartextTraffic"] = "false"
            buildConfigField("String", "API_BASE_URL", "\"${releaseApiBaseUrl.replace("\"", "\\\"")}\"")
            // Academic demo: sign the release APK with the debug key so it can
            // be installed on a device. Replace with a real keystore for a store.
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin {
    jvmToolchain(17)
}

dependencies {
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material.icons.core)
    implementation(libs.androidx.navigation.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.coil.compose)
    implementation(libs.coil.network.okhttp)
    implementation(libs.okhttp)
    implementation(libs.kotlinx.serialization.json)

    debugImplementation(libs.androidx.compose.ui.tooling)
}
