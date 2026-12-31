import { countryLabel, reasonLabel, spamTypeLabel, threatLevelLabel, withCount } from '../src/utils/labels';

const source = (path: string): string => require('fs').readFileSync(path, 'utf8');

describe('Spanish labels', () => {
  it('translates every reason the engine can store', () => {
    const analysis = source('src/services/SMSAnalysisService.ts');
    const reputation = source('src/services/PhoneNumberReputationService.ts');
    const literals = [
      ...Array.from(analysis.matchAll(/reason: '([^']+)'/g), m => m[1]),
      ...analysis
        .split('\n')
        .filter(line => /(primaryReason|warningReason) =|bodyPhoneScore > \d+ \?/.test(line))
        .flatMap(line => Array.from(line.matchAll(/'([^']+)'/g), m => m[1])),
      ...Array.from(reputation.matchAll(/label = '([^']+)'/g), m => m[1]).filter(label => label !== 'Unknown'),
      ...Array.from(source('src/screens/InboxScreen.tsx').matchAll(/reason: '([^']+)'/g), m => m[1]),
    ];
    expect(literals.length).toBeGreaterThanOrEqual(12);
    expect(literals.filter(reason => reasonLabel(reason) === reason)).toEqual([]);
  });

  it('translates the spam database reason including its type', () => {
    expect(reasonLabel('Spam database: scam')).toBe('Número en la lista negra: Estafa');
  });

  it('leaves unknown values untouched', () => {
    expect(reasonLabel('Motivo nuevo')).toBe('Motivo nuevo');
    expect(threatLevelLabel('otro')).toBe('otro');
  });

  it('translates levels, types and countries', () => {
    expect(threatLevelLabel('suspicious')).toBe('Sospechoso');
    expect(spamTypeLabel('commercial')).toBe('Comercial');
    expect(countryLabel('Spain (Local)')).toBe('España (local)');
  });

  it('agrees with the count', () => {
    expect([0, 1, 2].map(n => withCount(n, 'mensaje', 'mensajes'))).toEqual(['0 mensajes', '1 mensaje', '2 mensajes']);
  });
});
