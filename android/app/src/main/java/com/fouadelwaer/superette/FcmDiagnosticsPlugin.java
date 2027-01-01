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
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Locale;

@CapacitorPlugin(name = "FcmDiagnostics")
public class FcmDiagnosticsPlugin extends Plugin {
    private static final String TAG = "FcmDiagnosticsPlugin";
    private static final int MAX_ONESIGNAL_LOG_LINES = 15;
    private static final int LOGCAT_TAIL_LINES = 500;
    private static final int REACHABILITY_TIMEOUT_MS = 3000;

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

    private String checkOneSignalApiReachability() {
        HttpURLConnection conn = null;
        try {
            URL url = new URL("https://api.onesignal.com");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("HEAD");
            conn.setConnectTimeout(REACHABILITY_TIMEOUT_MS);
            conn.setReadTimeout(REACHABILITY_TIMEOUT_MS);
            conn.setInstanceFollowRedirects(false);
            int code = conn.getResponseCode();
            return "api.onesignal.com reachable (HTTP " + code + ")";
        } catch (Exception e) {
            String msg = (e.getMessage() != null && !e.getMessage().isEmpty())
                    ? e.getMessage()
                    : e.getClass().getSimpleName();
            return "ERROR: api.onesignal.com unreachable (" + e.getClass().getSimpleName() + ": " + msg + ")";
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    @PluginMethod
    public void getOneSignalLogs(PluginCall call) {
        JSObject result = new JSObject();
        Deque<String> matched = new ArrayDeque<>(MAX_ONESIGNAL_LOG_LINES);
        String logcatError = "";
        Process process = null;
        try {
            process = Runtime.getRuntime().exec(
                    new String[]{"logcat", "-d", "-t", String.valueOf(LOGCAT_TAIL_LINES)}
            );
            try (BufferedReader reader = new BufferedReader(
                    new InputStreamReader(process.getInputStream(), StandardCharsets.UTF_8)
            )) {
                String line;
                while ((line = reader.readLine()) != null) {
                    if (line.toLowerCase(Locale.US).contains("onesignal")) {
                        if (matched.size() >= MAX_ONESIGNAL_LOG_LINES) {
                            matched.removeFirst();
                        }
                        matched.addLast(line);
                    }
                }
            }
        } catch (Exception e) {
            String msg = (e.getMessage() != null && !e.getMessage().isEmpty())
                    ? e.getMessage()
                    : e.getClass().getSimpleName();
            Log.e(TAG, "Failed to read OneSignal logcat output", e);
            logcatError = "LOGCAT ERROR: " + msg;
        } finally {
            if (process != null) {
                process.destroy();
            }
        }

        String reachability = checkOneSignalApiReachability();
        StringBuilder sb = new StringBuilder();
        if (!logcatError.isEmpty()) {
            sb.append(logcatError);
        } else if (matched.isEmpty()) {
            sb.append("No OneSignal log lines found in last ").append(LOGCAT_TAIL_LINES).append(" logcat lines.");
        } else {
            boolean first = true;
            for (String entry : matched) {
                if (!first) {
                    sb.append('\n');
                }
                sb.append(entry);
                first = false;
            }
        }

        if (reachability.startsWith("ERROR:") || matched.isEmpty() || !logcatError.isEmpty()) {
            if (sb.length() > 0) {
                sb.append('\n');
            }
            sb.append(reachability);
        }

        result.put("logs", sb.toString());
        result.put("ok", logcatError.isEmpty() && !reachability.startsWith("ERROR:"));
        result.put("error", !logcatError.isEmpty()
                ? logcatError
                : (reachability.startsWith("ERROR:") ? reachability : ""));
        call.resolve(result);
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
