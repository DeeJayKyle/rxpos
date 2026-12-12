package io.github.rxpos;

import android.os.Bundle;
import android.webkit.WebSettings;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(RxPOSNative.class); // tells the app whether this build has Firebase (src/callpush.ts)
        super.onCreate(savedInstanceState);
        WebSettings s = getBridge().getWebView().getSettings();
        s.setSupportZoom(true);            // pinch to zoom
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);   // no +/- buttons on screen
        s.setUseWideViewPort(true);        // lets "Desktop view" lay the page out at PC width
        s.setLoadWithOverviewMode(true);
        // Android's own Back (gesture or button) goes to the app (src/mobilenav.tsx useAndroidBack): it closes the open
        // dialog, goes one page back, or on the first page puts RxPOS in the background. It used to close RxPOS.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                getBridge().triggerWindowJSEvent("rxposback");
            }
        });
    }
}
