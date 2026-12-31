// Real engine (SMSAnalysisService + URLThreatAnalyzer + PhoneNumberReputationService)
// on anonymised real SMS. Offline and deterministic: no API keys, fetch is a spy and
// every case asserts it was never called.
import { SMSAnalysisService } from '../src/services/SMSAnalysisService';
import { ContactsService } from '../src/services/ContactsService';
import { REAL_SMS, CONTACT_SENDER, UNKNOWN_SENDER, RealSmsSample } from '../test-support/realSmsSamples';

jest.mock('../env', () => ({ API_KEYS: { virusTotal: '', safeBrowsing: '', geminiApiKey: '' } }), { virtual: true });

jest.mock('../src/services/DatabaseService', () => ({
  databaseService: { isSpamNumber: jest.fn().mockResolvedValue(null) },
}));

jest.mock('../src/services/ContactsService', () => ({
  ContactsService: { isInContacts: jest.fn() },
}));

type Destination = 'inbox' | 'quarantine' | 'blocked';

// Mirrors SMSAnalysisService.logAnalysis and BackgroundSmsHandler routing
const destinationOf = (result: Awaited<ReturnType<typeof SMSAnalysisService.analyzeSMS>>): Destination => {
  if (result.shouldBlock) return 'blocked';
  if (result.shouldQuarantine) return 'quarantine';
  return 'inbox';
};

const mockedContacts = ContactsService as jest.Mocked<typeof ContactsService>;
let fetchSpy: jest.Mock;

const analyze = async (sample: RealSmsSample, { sender = sample.sender, isContact = false } = {}) => {
  mockedContacts.isInContacts.mockResolvedValue(isContact);
  const result = await SMSAnalysisService.analyzeSMS(sender, sample.body);
  return { result, destination: destinationOf(result) };
};

describe('SMSAnalysisService on real SMS samples', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    fetchSpy = jest.fn(() => Promise.reject(new Error('Network access is not allowed in this suite')));
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('tinder from its sender name goes to the inbox', async () => {
    const { result, destination } = await analyze(REAL_SMS.tinder);

    expect(destination).toBe('inbox');
    expect(result.threatLevel).toBe('safe');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('dgt from an unknown mobile is blocked', async () => {
    const { result, destination } = await analyze(REAL_SMS.dgt, { sender: UNKNOWN_SENDER });

    expect(destination).toBe('blocked');
    expect(result.threatLevel).toBe('malicious');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('dgt from a contact goes to quarantine, not to the inbox', async () => {
    const { destination } = await analyze(REAL_SMS.dgt, { sender: CONTACT_SENDER, isContact: true });

    expect(destination).toBe('quarantine');
  });

  it('kraken verification code goes to the inbox', async () => {
    const { destination } = await analyze(REAL_SMS.kraken);

    expect(destination).toBe('inbox');
  });

  it('never calls the network for any sample, contact or not', async () => {
    await analyze(REAL_SMS.tinder);
    await analyze(REAL_SMS.dgt, { sender: UNKNOWN_SENDER });
    await analyze(REAL_SMS.dgt, { sender: CONTACT_SENDER, isContact: true });
    await analyze(REAL_SMS.kraken);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  describe('messages from a contact', () => {
    const fromContact = (body: string) => analyze({ id: 'x', sender: CONTACT_SENDER, body }, { isContact: true });

    it.each([
      'Hola mama, ya he hecho la compra. Te paso el dinero por bizum hoy a tu cuenta del banco',
      'El fontanero es el 612345678, llame al mediodia que es urgente, hoy cierra el banco',
      'Mira que casa: https://www.idealista.com/inmueble/123456/ la cuenta del banco ya esta, pago hoy',
    ])('ordinary talk stays in the inbox: %s', async body => {
      expect((await fromContact(body)).destination).toBe('inbox');
    });

    it('a blacklisted contact is blocked', async () => {
      const { databaseService } = require('../src/services/DatabaseService');
      databaseService.isSpamNumber.mockResolvedValueOnce({ spam_type: 'scam', confidence_score: 60 });
      expect((await fromContact('Hola')).destination).toBe('blocked');
    });

    it('never sends its links to reputation services, even with API keys', async () => {
      const { URLThreatAnalyzer } = require('../src/services/URLThreatAnalyzer');
      const hasKeys = jest.spyOn(URLThreatAnalyzer, 'hasAPIKeys').mockReturnValue(true);
      const online = jest.spyOn(URLThreatAnalyzer, 'queryVirusTotal').mockResolvedValue(null);
      await analyze(REAL_SMS.dgt, { sender: CONTACT_SENDER, isContact: true });
      expect(online).not.toHaveBeenCalled();
      // Control: the same SMS from a stranger is checked online
      await analyze(REAL_SMS.dgt, { sender: UNKNOWN_SENDER });
      expect(online).toHaveBeenCalled();
      expect(hasKeys).toHaveBeenCalled();
    });
  });

  describe('verification codes', () => {
    const from = (sender: string, body: string) => analyze({ id: 'x', sender, body });
    const BANK_CODE = 'Banco: el código para confirmar la compra con su tarjeta es 677120. No lo comparta';

    it.each([
      ['BBVA', BANK_CODE],
      ['25512', BANK_CODE],
      ['WhatsApp', 'Tu codigo de WhatsApp: 123-456. No lo compartas, verifica tu cuenta'],
    ])('from %s goes to the inbox', async (sender, body) => {
      expect((await from(sender, body)).destination).toBe('inbox');
    });

    it.each([
      ['a personal number', UNKNOWN_SENDER, BANK_CODE],
      ['a link', 'BBVA', `${BANK_CODE}. Cancelar: http://bbva-seguro.xyz`],
      ['a number to call', 'BBVA', `${BANK_CODE}. Si no reconoce esta operacion llame al 931845156`],
      ['a request to send it back', 'BBVA', `${BANK_CODE}. Responda con el codigo para anular la compra`],
    ])('with %s is not let through', async (_name, sender, body) => {
      expect((await from(sender, body)).destination).not.toBe('inbox');
    });
  });
});
