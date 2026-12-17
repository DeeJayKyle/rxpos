# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile

# ---- RxPOS 1.47: code shrinking (R8) with everything the bridge reaches by name kept whole ----
# The bridge finds plugins and their methods by name from JavaScript, so nothing in them may be renamed or removed.
-keep class com.getcapacitor.** { *; }
-keep class com.capacitorjs.plugins.** { *; }
-keep class ee.forgr.capacitor_updater.** { *; }
-keep class io.github.rxpos.** { *; }
-keep class org.apache.cordova.** { *; }
-keep class * extends com.getcapacitor.Plugin { *; }
-keepattributes *Annotation*, Signature, InnerClasses, EnclosingMethod, Exceptions
# JavaScript interfaces of the WebView
-keepclassmembers class * { @android.webkit.JavascriptInterface <methods>; }
# Firebase messaging (calls ring with the app closed) and its JSON models
-keep class com.google.firebase.messaging.** { *; }
# crash reports keep their line numbers; class names stay readable in them
-keepattributes SourceFile, LineNumberTable
-dontobfuscate
-dontwarn javax.annotation.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**
