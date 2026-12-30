// Calls and messages for a closed phone, through Firebase. This module is part of the app only when the owner's
// google-services.json is in app/ (settings.gradle.kts); without it the app builds and runs the same, only silent when closed.
import groovy.json.JsonSlurper

plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
}

@Suppress("UNCHECKED_CAST")
val firebase = JsonSlurper().parse(rootProject.file("app/google-services.json")) as Map<String, Any>
val info = firebase["project_info"] as Map<String, Any>
@Suppress("UNCHECKED_CAST")
val client = (firebase["client"] as List<Map<String, Any>>).firstOrNull {
    ((it["client_info"] as Map<String, Any>)["android_client_info"] as Map<String, Any>)["package_name"] == "com.rxpos.v2test"
} ?: error("google-services.json has no Android app com.rxpos.v2test: add it in the Firebase project (OWNER_STEPS.md, step 3)")

android {
    namespace = "com.rxpos.v2test.push"
    compileSdk = 36
    defaultConfig {
        minSdk = 24
        consumerProguardFiles("keep.pro")
        // what Google's own build plugin would write; Firebase reads these names at start
        resValue("string", "google_app_id", (client["client_info"] as Map<String, Any>)["mobilesdk_app_id"] as String)
        resValue("string", "gcm_defaultSenderId", info["project_number"] as String)
        resValue("string", "project_id", info["project_id"] as String)
        resValue("string", "google_api_key", (client["api_key"] as List<Map<String, Any>>).first()["current_key"] as String)
    }
    buildFeatures { resValues = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin {
    compilerOptions { jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17 }
}

dependencies {
    implementation("com.google.firebase:firebase-messaging:26.0.3") // Apache-2.0
}
