package com.fouadelwaer.superette;

import android.util.Log;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.firebase.messaging.FirebaseMessaging;
import com.onesignal.Continue;
import com.onesignal.OneSignal;

@CapacitorPlugin(name = "FcmDiagnostics")
public class FcmDiagnosticsPlugin extends Plugin {
    private static final String TAG = "FcmDiagnosticsPlugin";

    private JSObject readNativeOneSignalStatus() {
        JSObject result = new JSObject();
        try {
            String id = OneSignal.getUser().getPushSubscription().getId();
            String token = OneSignal.getUser().getPushSubscription().getToken();
            boolean optedIn = OneSignal.getUser().getPushSubscription().getOptedIn();
            result.put("id", id != null ? id.trim() : "");
            result.put("token", token != null ? token.trim() : "");
            result.put("optedIn", optedIn);
            result.put("ok", true);
            result.put("error", "");
        } catch (Exception e) {
            String msg = (e.getMessage() != null && !e.getMessage().isEmpty())
                    ? e.getMessage()
                    : e.getClass().getSimpleName();
            Log.e(TAG, "Failed to read native OneSignal push subscription status", e);
            result.put("id", "");
            result.put("token", "");
            result.put("optedIn", false);
            result.put("ok", false);
            result.put("error", msg);
        }
        return result;
    }

    @PluginMethod
    public void getNativeOneSignalStatus(PluginCall call) {
        call.resolve(readNativeOneSignalStatus());
    }

    @PluginMethod
    public void forceNativeOneSignalOptIn(PluginCall call) {
        try {
            OneSignal.getUser().getPushSubscription().optIn();
            OneSignal.getNotifications().requestPermission(true, Continue.none());
            call.resolve(readNativeOneSignalStatus());
        } catch (Exception e) {
            String msg = (e.getMessage() != null && !e.getMessage().isEmpty())
                    ? e.getMessage()
                    : e.getClass().getSimpleName();
            Log.e(TAG, "Failed to force native OneSignal opt-in", e);
            JSObject result = new JSObject();
            result.put("id", "");
            result.put("token", "");
            result.put("optedIn", false);
            result.put("ok", false);
            result.put("error", msg);
            call.resolve(result);
        }
    }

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
