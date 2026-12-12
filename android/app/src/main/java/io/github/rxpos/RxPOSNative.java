package io.github.rxpos;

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
        call.resolve(r);
    }

    // Back on the first page: RxPOS goes to the background, as other apps do (src/mobilenav.tsx useAndroidBack)
    @PluginMethod
    public void leave(PluginCall call) {
        getActivity().runOnUiThread(() -> getActivity().moveTaskToBack(true));
        call.resolve();
    }
}
