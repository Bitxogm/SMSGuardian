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

const { databaseService } = require('../src/services/DatabaseService');
const { ContactsService } = require('../src/services/ContactsService');
const { phoneVariants } = require('../src/utils/phoneUtils');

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

  it('never logs the sender, the body or its links', async () => {
    const link = 'ourl.jp/secreto';
    const spies = (['log', 'warn', 'error', 'info'] as const).map(level =>
      jest.spyOn(console, level).mockImplementation(() => {})
    );
    const bodies = [BODY, `DGT: ultimo aviso, paga la multa ahora: ${link}`];

    for (const messageBody of bodies) {
      await backgroundSmsHandler({ phoneNumber: SENDER, messageBody, timestamp: TIMESTAMP });
    }
    await backgroundSmsHandler({ phoneNumber: SENDER, messageBody: '', timestamp: TIMESTAMP });

    const output = JSON.stringify(spies.flatMap(spy => spy.mock.calls));
    expect(output).toContain('Analyzing SMS in background');
    [SENDER, link, ...bodies].forEach(secret => expect(output).not.toContain(secret));
  });

  const destination = async (phoneNumber: string, messageBody: string) => {
    await backgroundSmsHandler({ phoneNumber, messageBody, timestamp: TIMESTAMP });
    const count = (table: string) => mockState.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
    return { inbox: count('inbox'), quarantine: count('quarantined_sms'), blocked: count('blocked_sms') };
  };
  const INBOX = { inbox: 1, quarantine: 0, blocked: 0 };
  const QUARANTINE = { inbox: 0, quarantine: 1, blocked: 0 };
  const BLOCKED = { inbox: 0, quarantine: 0, blocked: 1 };

  describe('the same number written in different formats', () => {
    const FORMATS = ['612345678', '+34612345678', '0034612345678', '34612345678', '+34 612 34-56.78'];
    const pairs = FORMATS.flatMap(saved => FORMATS.map(sender => [saved, sender] as const));
    beforeEach(() => mockState.db.exec('DELETE FROM spam_numbers; DELETE FROM user_contacts;'));
    afterAll(() => mockState.db.exec('DELETE FROM spam_numbers; DELETE FROM user_contacts;'));

    it.each(pairs)('blacklisted as %s blocks an SMS from %s', async (saved, sender) => {
      // Inserted directly: rows saved by earlier versions must match without a migration
      mockState.db.prepare("INSERT INTO spam_numbers (phone_number, spam_type) VALUES (?, 'scam')").run(saved);
      expect(await destination(sender, BODY)).toEqual(BLOCKED);
    });

    it.each(pairs)('whitelisted as %s is recognised from %s', async (saved, sender) => {
      mockState.db.prepare("INSERT INTO user_contacts (phone_number, contact_name) VALUES (?, 'Ana')").run(saved);
      expect(await ContactsService.isInContacts(sender)).toBe(true);
    });

    it('does not match other numbers, and adding another spelling does not duplicate it', async () => {
      await databaseService.addSpamNumber('612345678', 'scam');
      await databaseService.addSpamNumber('+34612345678', 'scam');
      expect(await databaseService.getSpamNumbersCount()).toBe(1);
      expect(await databaseService.isSpamNumber('+34612345679')).toBeNull();
      expect(await databaseService.isSpamNumber('+33612345678')).toBeNull();
    });

    it('keeps short codes, sender names and foreign numbers apart', () => {
      expect(phoneVariants('Kraken')).toEqual(['Kraken']);
      expect(phoneVariants('34600')).toEqual(['34600']);
      expect(phoneVariants('0033612345678')).toEqual(['+33612345678', '0033612345678']);
    });
  });

  it.each([
    ['a bank notice with no link nor phone goes to quarantine', 'Banco: su tarjeta caduca hoy', QUARANTINE],
    ['the same notice with a link is blocked', 'Banco: su tarjeta caduca hoy. Entra en http://banco-seguro.xyz', BLOCKED],
    ['the same notice with a number to call is blocked', 'Banco: su tarjeta caduca hoy. Llame al 912345678', BLOCKED],
    ['an ordinary message goes to the inbox', BODY, INBOX],
  ])('%s', async (_name, body, expected) => {
    expect(await destination(SENDER, body)).toEqual(expected);
  });

  it('a blocked SMS keeps the time it was received', async () => {
    await destination(SENDER, 'Banco: su tarjeta caduca hoy. Llame al 912345678');
    expect(mockState.db.prepare('SELECT timestamp FROM blocked_sms').get().timestamp).toBe(TIMESTAMP);
  });
});
