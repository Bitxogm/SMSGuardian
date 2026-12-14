import { DeviceEventEmitter, NativeModules, Platform } from 'react-native';
import { PermissionsService } from './PermissionsService';

const { SMSModule } = NativeModules;

/**
 * Foreground listener. Incoming SMS are analysed, stored and notified only by the Headless
 * task (BackgroundSmsHandler), which also runs while the app is open; this listener just
 * refreshes the UI so a second path cannot duplicate them.
 */
export class SMSInterceptorService {
  private static listener: any = null;

  static async initialize(): Promise<void> {
    console.log('🔧 SMS Interceptor initializing...');
    try {
      console.log('Initializing SMS Interceptor...');
      const hasPermissions = await PermissionsService.checkSMSPermissions();
      if (!hasPermissions) {
        console.log('SMS permissions not granted, requesting...');
        const granted = await PermissionsService.requestSMSPermissions();
        if (!granted) {
          console.log('SMS permissions denied');
          return;
        }
      }
      console.log('Setting up SMS_RECEIVED listener...');

      this.listener = DeviceEventEmitter.addListener('SMS_RECEIVED', this.handleSMSReceived);
      console.log('✅ SMS Interceptor initialized - listening for SMS_RECEIVED');

      // Create notification channel on init
      if (Platform.OS === 'android') {
        SMSModule.createNotificationChannel();
      }

    } catch (error) {
      console.error('Error initializing SMS interceptor:', error);
    }
  }

  private static handleSMSReceived = () => {
    DeviceEventEmitter.emit('STATS_UPDATED');
  };

  static destroy(): void {
    if (this.listener) {
      this.listener.remove();
      this.listener = null;
    }
  }
}
