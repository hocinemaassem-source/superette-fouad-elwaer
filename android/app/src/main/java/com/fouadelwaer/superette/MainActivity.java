package com.fouadelwaer.superette;

import android.os.Bundle;
import android.util.Log;
import com.getcapacitor.BridgeActivity;
import com.onesignal.OneSignal;

public class MainActivity extends BridgeActivity {
    private static final String TAG = "MainActivity";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(FcmDiagnosticsPlugin.class);
        super.onCreate(savedInstanceState);
        try {
            OneSignal.getUser().getPushSubscription().optIn();
        } catch (Exception e) {
            Log.e(TAG, "Failed to opt in to OneSignal push subscription", e);
        }
    }
}
