package com.fouadelwaer.superette;

import android.app.Application;
import android.util.Log;
import com.onesignal.OneSignal;
import com.onesignal.debug.LogLevel;

public class SuperetteApplication extends Application {
    private static final String TAG = "SuperetteApplication";
    public static final String ONESIGNAL_APP_ID = "cea91871-c9c5-484c-b19d-21fa5c9930cb";

    @Override
    public void onCreate() {
        super.onCreate();
        try {
            OneSignal.getDebug().setLogLevel(LogLevel.VERBOSE);
            OneSignal.initWithContext(this, ONESIGNAL_APP_ID);
        } catch (Exception e) {
            Log.e(TAG, "Failed to initialize OneSignal in Application.onCreate", e);
        }
    }
}
