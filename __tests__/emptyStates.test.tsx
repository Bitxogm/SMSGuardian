import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Text } from 'react-native';
import { BlockedSMSScreen } from '../src/screens/BlockedSMSScreen';
import { QuarantineScreen } from '../src/screens/QuarantineScreen';
import { databaseService } from '../src/services/DatabaseService';
import { QuarantineService } from '../src/services/QuarantineService';

let mockFocused = true;
jest.mock('@react-navigation/native', () => ({
  useIsFocused: () => mockFocused,
  useNavigation: () => ({ navigate: jest.fn() }),
}));
jest.mock('../src/services/DatabaseService', () => ({ databaseService: { getBlockedMessages: jest.fn() } }));
jest.mock('../src/services/QuarantineService', () => ({ QuarantineService: { getQuarantinedSMS: jest.fn() } }));
jest.mock('../src/services/URLThreatAnalyzer', () => ({ URLThreatAnalyzer: {} }));

const getBlocked = databaseService.getBlockedMessages as jest.Mock;
const getQuarantined = QuarantineService.getQuarantinedSMS as jest.Mock;

const row = {
  id: 1,
  phone_number: '+34600000001',
  message_content: 'Mensaje',
  block_reason: 'test',
  quarantine_reason: 'test',
  threat_level: 'malicious',
  timestamp: 1760000000000,
};

const mounted: ReactTestRenderer.ReactTestRenderer[] = [];
const render = async (element: React.ReactElement) => {
  let renderer: ReactTestRenderer.ReactTestRenderer;
  await act(async () => { renderer = ReactTestRenderer.create(element); });
  mounted.push(renderer!);
  return renderer!;
};
const text = (renderer: ReactTestRenderer.ReactTestRenderer) =>
  renderer.root.findAllByType(Text).map(node => [node.props.children].flat().join('')).join('\n');

beforeEach(() => {
  mockFocused = true;
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => act(() => mounted.splice(0).forEach(r => r.unmount())));

it.each([
  ['Cuarentena', QuarantineScreen, getQuarantined, 'No hay mensajes en cuarentena'],
  ['Bloqueados', BlockedSMSScreen, getBlocked, 'No hay SMS bloqueados'],
] as const)('%s shows its empty message only with 0 items', async (_name, Screen, loader, message) => {
  loader.mockResolvedValue([]);
  expect(text(await render(<Screen />))).toContain(message);

  loader.mockResolvedValue([row]);
  const filled = text(await render(<Screen />));
  expect(filled).not.toContain(message);
  expect(filled).toContain(row.phone_number);
});

it('Bloqueados reloads when the tab regains focus', async () => {
  getBlocked.mockResolvedValue([]);
  mockFocused = false;
  const renderer = await render(<BlockedSMSScreen />);
  getBlocked.mockResolvedValue([row]);
  mockFocused = true;
  await act(async () => { renderer.update(<BlockedSMSScreen />); });
  expect(text(renderer)).toContain(row.phone_number);
});
