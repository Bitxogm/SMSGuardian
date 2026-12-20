package com.smsguardian;

import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.bridge.WritableArray;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.modules.core.DeviceEventManagerModule;
import android.util.Log;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import android.app.PendingIntent;
import android.content.Intent;
import android.database.Cursor;
import android.provider.ContactsContract;
import android.content.ContentValues;
import android.net.Uri;
import android.provider.Telephony;

public class SMSModule extends ReactContextBaseJavaModule {
    private static final String TAG = "SMSModule";
    private static ReactApplicationContext reactContext;
    private static final String CHANNEL_ID = "sms_guardian_channel";

    public SMSModule(ReactApplicationContext context) {
        super(context);
        reactContext = context;
        Log.d(TAG, "SMSModule initialized");
    }

    @Override
    public String getName() {
        return "SMSModule";
    }

    @ReactMethod
    public void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            CharSequence name = "SMS Guardian Notifications";
            String description = "Notifications for valid SMS messages";
            int importance = NotificationManager.IMPORTANCE_HIGH;
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, name, importance);
            channel.setDescription(description);
            
            NotificationManager notificationManager = reactContext.getSystemService(NotificationManager.class);
            if (notificationManager != null) {
                notificationManager.createNotificationChannel(channel);
            }
        }
    }

    /**
     * Identity of one SMS: sender + body + PDU timestamp. Used by the receiver dedupe and as
     * the source of the notification id, so a repeated delivery replaces instead of stacking.
     */
    public static String messageKey(String phoneNumber, String messageBody, long timestamp) {
        return phoneNumber + '\0' + messageBody + '\0' + timestamp;
    }

    static boolean isDefaultSmsApp(Context context) {
        return context.getPackageName().equals(Telephony.Sms.getDefaultSmsPackage(context));
    }

    /**
     * Whether SMSGuardian must post its own notification for an SMS it let through.
     * Only as the default SMS app: otherwise the system SMS app already notifies, and a second
     * notice would duplicate it. Quarantine/block notices are not governed by this.
     * The default SMS role work (C1 to C3) is expected to revisit this condition.
     */
    static boolean allowedSmsNeedsOwnNotification(Context context) {
        return isDefaultSmsApp(context);
    }

    @ReactMethod
    public void shouldNotifyAllowedSms(Promise promise) {
        try {
            promise.resolve(allowedSmsNeedsOwnNotification(getReactApplicationContext()));
        } catch (Exception e) {
            Log.e(TAG, "Could not check the default SMS app", e);
            promise.resolve(false);
        }
    }

    /** Lets the UI show whether SMSGuardian currently holds the default SMS app role. */
    @ReactMethod
    public void checkIsDefaultSmsApp(Promise promise) {
        try {
            promise.resolve(isDefaultSmsApp(getReactApplicationContext()));
        } catch (Exception e) {
            Log.e(TAG, "Could not check the default SMS app", e);
            promise.resolve(false);
        }
    }

    @ReactMethod
    public void showNotification(String phoneNumber, String messageBody, double timestamp) {
        try {
            Context context = getReactApplicationContext();
            Intent intent = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
            if (intent != null) {
                intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
            }
            PendingIntent pendingIntent = PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE);

            NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
                    .setSmallIcon(android.R.drawable.sym_action_chat)
                    .setContentTitle("SMS Guardian: Nuevo Mensaje")
                    .setContentText(phoneNumber + ": " + messageBody)
                    .setPriority(NotificationCompat.PRIORITY_MAX) // HEADS UP
                    .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                    .setDefaults(NotificationCompat.DEFAULT_ALL)
                    .setContentIntent(pendingIntent)
                    .setAutoCancel(true);

            NotificationManagerCompat notificationManager = NotificationManagerCompat.from(context);
            // Stable id per message: a repeated call for the same SMS replaces the notice
            int notificationId = messageKey(phoneNumber, messageBody, (long) timestamp).hashCode();
            notificationManager.notify(notificationId, builder.build());
        } catch (Exception e) {
            Log.e(TAG, "Error showing notification", e);
        }
    }

    @ReactMethod
    public void getDeviceContacts(Promise promise) {
        try {
            WritableArray contactsArray = Arguments.createArray();
            Context context = getReactApplicationContext();
            
            String[] projection = {
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                ContactsContract.CommonDataKinds.Phone.NUMBER,
                ContactsContract.CommonDataKinds.Phone.CONTACT_ID
            };

            Cursor cursor = context.getContentResolver().query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                projection,
                null,
                null,
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " ASC"
            );

            if (cursor != null) {
                try {
                    int nameIndex = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME);
                    int numberIndex = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                    int idIndex = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.CONTACT_ID);

                    while (cursor.moveToNext()) {
                        String name = cursor.getString(nameIndex);
                        String number = cursor.getString(numberIndex);
                        String id = cursor.getString(idIndex);

                        if (name != null && number != null) {
                            WritableMap contactMap = Arguments.createMap();
                            contactMap.putString("name", name);
                            contactMap.putString("phoneNumber", number);
                            contactMap.putString("id", id);
                            contactsArray.pushMap(contactMap);
                        }
                    }
                    promise.resolve(contactsArray);
                } finally {
                    cursor.close();
                }
            } else {
                promise.resolve(Arguments.createArray());
            }
        } catch (Exception e) {
            promise.reject("CONTACTS_ERROR", e.getMessage());
        }
    }

    /**
     * Writes an allowed SMS to the system SMS provider. Only the default SMS app may write
     * there; otherwise the system SMS app already stored it. Idempotent: if the same
     * address + body with a date within 2 s is already present, nothing is inserted.
     */
    @ReactMethod
    public void saveSmsToInbox(String phoneNumber, String messageBody, double timestamp, Promise promise) {
        try {
            Context context = getReactApplicationContext();
            if (!isDefaultSmsApp(context)) {
                Log.d(TAG, "Not the default SMS app: provider write skipped");
                promise.resolve(false);
                return;
            }

            long date = (long) timestamp;
            if (existsInProvider(context, phoneNumber, messageBody, date)) {
                Log.d(TAG, "SMS already in the provider: insert skipped");
                promise.resolve(true);
                return;
            }

            ContentValues values = new ContentValues();
            values.put("address", phoneNumber);
            values.put("body", messageBody);
            values.put("read", 0); // 0 = unread, 1 = read
            values.put("date", (long) timestamp);
            values.put("type", 1); // 1 = Inbox, 2 = Sent

            Uri uri = context.getContentResolver().insert(Telephony.Sms.Inbox.CONTENT_URI, values);
            
            if (uri != null) {
                Log.d(TAG, "SMS saved to inbox: " + uri.toString());
                promise.resolve(true);
            } else {
                Log.e(TAG, "Failed to save SMS to inbox. Is app default SMS handler?");
                promise.resolve(false); 
            }
        } catch (Exception e) {
            Log.e(TAG, "Error saving SMS to inbox", e);
            promise.resolve(false); // Graceful fail
        }
    }

    private static boolean existsInProvider(Context context, String phoneNumber, String messageBody, long date) {
        String selection = Telephony.Sms.ADDRESS + " = ? AND " + Telephony.Sms.BODY + " = ? AND "
                + Telephony.Sms.DATE + " BETWEEN ? AND ?";
        String[] args = {
            phoneNumber,
            messageBody,
            String.valueOf(date - 2000),
            String.valueOf(date + 2000)
        };
        try (Cursor cursor = context.getContentResolver().query(
                Telephony.Sms.Inbox.CONTENT_URI, new String[] { Telephony.Sms._ID }, selection, args, null)) {
            return cursor != null && cursor.getCount() > 0;
        }
    }

    public static void sendSMSEvent(String phoneNumber, String messageBody, long timestamp) {
        sendLogEvent("SMS_RECEIVED", phoneNumber, messageBody, timestamp, null);
    }

    public static void sendBlockedSMSEvent(String phoneNumber, String messageBody, long timestamp, String reason) {
        sendLogEvent("SMS_BLOCKED", phoneNumber, messageBody, timestamp, reason);
    }

    private static void sendLogEvent(String eventName, String phoneNumber, String messageBody, long timestamp, String reason) {
        Log.d(TAG, "Sending event: " + eventName + " for " + phoneNumber);
        
        if (reactContext != null) {
            try {
                WritableMap params = Arguments.createMap();
                params.putString("phoneNumber", phoneNumber);
                params.putString("messageBody", messageBody);
                params.putDouble("timestamp", timestamp);
                if (reason != null) {
                    params.putString("reason", reason);
                }

                reactContext
                    .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
                    .emit(eventName, params);

                Log.e(TAG, "Event " + eventName + " emitted successfully to JS");
            } catch (Exception e) {
                Log.e(TAG, "Error sending event " + eventName, e);
            }
        } else {
            Log.e(TAG, "React context is null - Cannot emit event " + eventName);
        }
    }
}