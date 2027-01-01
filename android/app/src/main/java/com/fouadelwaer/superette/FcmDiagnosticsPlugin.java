package com.fouadelwaer.superette;

import android.util.Log;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.firebase.messaging.FirebaseMessaging;

@CapacitorPlugin(name = "FcmDiagnostics")
public class FcmDiagnosticsPlugin extends Plugin {
    private static final String TAG = "FcmDiagnosticsPlugin";

    @PluginMethod
    public void getFcmStatus(PluginCall call) {
        try {
            FirebaseMessaging.getInstance()
                    .getToken()
                    .addOnCompleteListener(task -> {
                        JSObject result = new JSObject();
                        if (task.isSuccessful()) {
                            String token = task.getResult();
                            if (token != null && !token.isEmpty()) {
                                String prefix = token.substring(0, Math.min(12, token.length()));
                                result.put("status", "FCM OK: " + prefix + "...");
                                result.put("ok", true);
                            } else {
                                result.put("status", "FCM ERROR: Empty token returned");
                                result.put("ok", false);
                            }
                        } else {
                            Exception e = task.getException();
                            String msg = (e != null && e.getMessage() != null && !e.getMessage().isEmpty())
                                    ? e.getMessage()
                                    : (e != null ? e.getClass().getSimpleName() : "Unknown FCM error");
                            Log.e(TAG, "FCM getToken failed", e);
                            result.put("status", "FCM ERROR: " + msg);
                            result.put("ok", false);
                        }
                        call.resolve(result);
                    });
        } catch (Exception e) {
            String msg = (e.getMessage() != null && !e.getMessage().isEmpty())
                    ? e.getMessage()
                    : e.getClass().getSimpleName();
            Log.e(TAG, "FCM getToken threw", e);
            JSObject result = new JSObject();
            result.put("status", "FCM ERROR: " + msg);
            result.put("ok", false);
            call.resolve(result);
        }
    }
}
