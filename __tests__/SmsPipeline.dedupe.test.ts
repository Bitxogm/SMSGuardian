// Incoming SMS pipeline with the real engine and real SQLite in memory (node:sqlite, Node >= 22.13).
// The native SMSModule is a mock: its own dedupe/default-app logic is Java and is checked on device.
import type { backgroundSmsHandler as Handler } from '../src/services/BackgroundSmsHandler';
import type { SMSInterceptorService as Interceptor } from '../src/services/SMSInterceptorService';
import { DeviceEventEmitter, NativeModules, Platform } from 'react-native';

jest.mock('react-native-sqlite-storage', () => {
  const { DatabaseSync } = require('node:sqlite');

  const openDatabase = async () => {
    mockState.db = mockState.db ?? new DatabaseSync(':memory:');
    const db = mockState.db;
    return {
      executeSql: async (sql: string, params: unknown[] = []) => {
        const stmt = db.prepare(sql);
        if (/^\s*(SELECT|PRAGMA)/i.test(sql)) {
          const rows = stmt.all(...params);
          return [{ rows: { length: rows.length, item: (i: number) => rows[i] }, rowsAffected: 0 }];
        }
        const result = stmt.run(...params);
        return [{
          rows: { length: 0, item: () => undefined },
          rowsAffected: Number(result.changes),
          insertId: Number(result.lastInsertRowid),
        }];
      },
    };
  };

  return {
    __esModule: true,
    default: { DEBUG: () => {}, enablePromise: () => {}, openDatabase },
  };
});

jest.mock('../env', () => ({ API_KEYS: { virusTotal: '', safeBrowsing: '', geminiApiKey: '' } }), { virtual: true });

jest.mock('../src/services/PermissionsService', () => ({
  PermissionsService: { checkSMSPermissions: jest.fn().mockResolvedValue(true) },
}));

const mockState: { db: any } = { db: null };

const smsModule = {
  saveSmsToInbox: jest.fn(),
  shouldNotifyAllowedSms: jest.fn(),
  showNotification: jest.fn(),
  createNotificationChannel: jest.fn(),
};
// Services read NativeModules.SMSModule at import time, so it is set before requiring them
NativeModules.SMSModule = smsModule;
// The Jest preset simulates iOS; the provider and notification branch is Android-only
Object.defineProperty(Platform, 'OS', { get: () => 'android' });
const { backgroundSmsHandler } = require('../src/services/BackgroundSmsHandler') as { backgroundSmsHandler: typeof Handler };
const { SMSInterceptorService } = require('../src/services/SMSInterceptorService') as { SMSInterceptorService: typeof Interceptor };
const { resetSmsClaims } = require('../src/services/smsDedupe');

const SENDER = '+34611111111';
const BODY = 'Hola, ¿quedamos mañana a las 10 en la oficina?';
const OTHER_BODY = 'Te llamo luego para lo del coche.';
const TIMESTAMP = 1760000000000;

const inboxRows = () => mockState.db.prepare('SELECT phone_number, message_content, timestamp FROM inbox').all();

describe('incoming SMS pipeline', () => {
  beforeAll(async () => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    await SMSInterceptorService.initialize();
  });

  afterAll(() => {
    SMSInterceptorService.destroy();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    resetSmsClaims();
    smsModule.saveSmsToInbox.mockResolvedValue(true);
    smsModule.shouldNotifyAllowedSms.mockResolvedValue(true);
    if (mockState.db) mockState.db.exec('DELETE FROM inbox; DELETE FROM quarantined_sms; DELETE FROM blocked_sms;');
  });

  it('the same SMS delivered twice through both paths is stored and notified once', async () => {
    const sms = { phoneNumber: SENDER, messageBody: BODY, timestamp: TIMESTAMP };

    // Live JS event plus two Headless runs (e.g. SMS_DELIVER and SMS_RECEIVED)
    DeviceEventEmitter.emit('SMS_RECEIVED', sms);
    await Promise.all([backgroundSmsHandler(sms), backgroundSmsHandler(sms)]);

    expect(inboxRows()).toEqual([{ phone_number: SENDER, message_content: BODY, timestamp: TIMESTAMP }]);
    expect(smsModule.saveSmsToInbox).toHaveBeenCalledTimes(1);
    expect(smsModule.showNotification).toHaveBeenCalledTimes(1);
    expect(smsModule.showNotification).toHaveBeenCalledWith(SENDER, BODY, TIMESTAMP);
  });

  it('another SMS from the same sender is processed', async () => {
    await backgroundSmsHandler({ phoneNumber: SENDER, messageBody: BODY, timestamp: TIMESTAMP });
    await backgroundSmsHandler({ phoneNumber: SENDER, messageBody: OTHER_BODY, timestamp: TIMESTAMP + 5000 });

    expect(inboxRows()).toHaveLength(2);
    expect(smsModule.saveSmsToInbox).toHaveBeenCalledTimes(2);
    expect(smsModule.showNotification).toHaveBeenCalledTimes(2);
  });

  it('posts no own notification for an allowed SMS when it is not the default SMS app', async () => {
    smsModule.shouldNotifyAllowedSms.mockResolvedValue(false);

    await backgroundSmsHandler({ phoneNumber: SENDER, messageBody: BODY, timestamp: TIMESTAMP });

    expect(inboxRows()).toHaveLength(1);
    expect(smsModule.showNotification).not.toHaveBeenCalled();
  });
});
