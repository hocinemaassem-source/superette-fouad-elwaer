package com.fouadelwaer.superette;

import android.os.Bundle;
import android.util.Log;
import com.getcapacitor.BridgeActivity;
import com.onesignal.OneSignal;
import com.onesignal.debug.LogLevel;

public class MainActivity extends BridgeActivity {
    private static final String TAG = "MainActivity";
    private static final String ONESIGNAL_APP_ID = "cea91871-c9c5-484c-b19d-21fa5c9930cb";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            OneSignal.getDebug().setLogLevel(LogLevel.VERBOSE);
            OneSignal.initWithContext(this, ONESIGNAL_APP_ID);
            OneSignal.getUser().getPushSubscription().optIn();
        } catch (Exception e) {
            Log.e(TAG, "Failed to initialize OneSignal", e);
        }
    }
}
