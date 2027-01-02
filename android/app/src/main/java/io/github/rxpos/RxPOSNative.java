package io.github.rxpos;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// Whether this build carries Firebase. Asking Firebase for a push token in a build without it crashes the app, so
// src/callpush.ts asks this first (older builds lack the plugin and answer "no").
@CapacitorPlugin(name = "RxPOSNative")
public class RxPOSNative extends Plugin {
    @PluginMethod
    public void firebase(PluginCall call) {
        int id = getContext().getResources().getIdentifier("google_app_id", "string", getContext().getPackageName());
        JSObject r = new JSObject();
        r.put("firebase", id != 0);
        if (id != 0) ringChannel();
        call.resolve(r);
    }

    // Calls ring with the phone's own ringtone, also when RxPOS is closed: the cloud's "Incoming call" uses this channel.
    // A channel's sound can't be changed once it exists, so it is made here before src/callpush.ts names it.
    private void ringChannel() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationChannel c = new NotificationChannel("calls", "Incoming calls", NotificationManager.IMPORTANCE_HIGH);
        c.setDescription("Colleagues calling you on RxPOS");
        c.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        c.enableVibration(true);
        c.setVibrationPattern(new long[] { 0, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000 });
        c.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
        getContext().getSystemService(NotificationManager.class).createNotificationChannel(c);
    }

    // Back on the first page: RxPOS goes to the background, as other apps do (src/mobilenav.tsx useAndroidBack)
    @PluginMethod
    public void leave(PluginCall call) {
        getActivity().runOnUiThread(() -> getActivity().moveTaskToBack(true));
        call.resolve();
    }
}
