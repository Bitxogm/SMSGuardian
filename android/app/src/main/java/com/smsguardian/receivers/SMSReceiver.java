package com.smsguardian.receivers;

import com.smsguardian.SMSModule;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.provider.Telephony;
import android.telephony.SmsMessage;
import android.util.Log;

import java.util.concurrent.ConcurrentHashMap;

public class SMSReceiver extends BroadcastReceiver {
    private static final String TAG = "SMSGuardian";

    // When SMSGuardian is the default SMS app Android may deliver the same message as both
    // SMS_DELIVER and SMS_RECEIVED. Each message must reach JS exactly once.
    private static final long DEDUPE_WINDOW_MS = 10_000;
    private static final int DEDUPE_MAX_ENTRIES = 200;
    private static final ConcurrentHashMap<String, Long> recentMessages = new ConcurrentHashMap<>();

    @Override
    public void onReceive(Context context, Intent intent) {
        Log.e(TAG, "onReceive Triggered! Action: " + intent.getAction());
        if (Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(intent.getAction()) || Telephony.Sms.Intents.SMS_DELIVER_ACTION.equals(intent.getAction())) {
            Log.e(TAG, "SMS_RECEIVED intent received - DEBUG MODE");

            try {
                // All parts of a multipart SMS arrive in one intent: join them into one message
                SmsMessage[] parts = Telephony.Sms.Intents.getMessagesFromIntent(intent);
                if (parts == null || parts.length == 0 || parts[0] == null) {
                    return;
                }

                StringBuilder body = new StringBuilder();
                for (SmsMessage part : parts) {
                    if (part != null && part.getMessageBody() != null) {
                        body.append(part.getMessageBody());
                    }
                }

                String phoneNumber = parts[0].getOriginatingAddress();
                String messageBody = body.toString();
                long timestamp = parts[0].getTimestampMillis();

                Log.e(TAG, "SMS intercepted from: " + phoneNumber);
                Log.e(TAG, "Message: " + messageBody);

                String key = SMSModule.messageKey(phoneNumber, messageBody, timestamp);
                if (!isFirstDelivery(key)) {
                    Log.d(TAG, "Duplicate delivery ignored (" + intent.getAction() + ", " + parts.length + " part(s))");
                    return;
                }
                Log.d(TAG, "Processing SMS (" + intent.getAction() + ", " + parts.length + " part(s))");

                // PASS ALL TO JS (JS will decide to block or notify)
                sendSMSToReactNative(context, phoneNumber, messageBody, timestamp);
            } catch (Exception e) {
                Log.e(TAG, "Error processing SMS", e);
            }
        }
    }

    /**
     * Records the message key and returns false if the same key was already seen within the
     * dedupe window. Thread-safe and bounded: old entries are pruned on every call.
     */
    static boolean isFirstDelivery(String key) {
        long now = SystemClock.elapsedRealtime();
        recentMessages.entrySet().removeIf(entry -> now - entry.getValue() > DEDUPE_WINDOW_MS);
        if (recentMessages.size() >= DEDUPE_MAX_ENTRIES) {
            recentMessages.clear();
        }
        return recentMessages.putIfAbsent(key, now) == null;
    }

    private void sendSMSToReactNative(Context context, String phoneNumber, String messageBody, long timestamp) {
        // 1. Tell a running UI so it can refresh (it does not process the message)
        try {
            SMSModule.sendSMSEvent(phoneNumber, messageBody, timestamp);
            Log.d(TAG, "SMS event passed to React Native Module");
        } catch (Exception e) {
            Log.e(TAG, "Error sending SMS via module", e);
        }

        // 2. The Headless task is the only path that analyses, stores and notifies
        try {
            Intent serviceIntent = new Intent(context, com.smsguardian.services.HeadlessSmsSendService.class);
            Bundle bundle = new Bundle();
            bundle.putString("phoneNumber", phoneNumber);
            bundle.putString("messageBody", messageBody);
            bundle.putLong("timestamp", timestamp);
            serviceIntent.putExtras(bundle);

            context.startService(serviceIntent);
            com.facebook.react.HeadlessJsTaskService.acquireWakeLockNow(context);
            Log.d(TAG, "Headless Service started");
        } catch (Exception e) {
            Log.e(TAG, "Error starting Headless Service", e);
        }
    }
}
