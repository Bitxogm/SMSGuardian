import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Text, TouchableOpacity } from 'react-native';
import { InboxScreen } from '../src/screens/InboxScreen';
import { databaseService } from '../src/services/DatabaseService';

jest.mock('../src/services/DatabaseService', () => ({
  databaseService: { getInboxMessages: jest.fn() },
}));
jest.mock('../src/services/URLThreatAnalyzer', () => ({ URLThreatAnalyzer: {} }));

const LONG_BODY = [
  'Primera línea del mensaje con bastante texto para ocupar el ancho.',
  'Segunda línea con más detalles que tampoco caben en una sola fila.',
  'Tercera línea: aquí se cortaba antes el mensaje en la bandeja.',
  'Cuarta línea que antes no se podía leer de ninguna forma.',
  'Quinta línea con el final del mensaje.',
].join('\n');

const mockedDb = databaseService as jest.Mocked<typeof databaseService>;

describe('InboxScreen long messages', () => {
  let renderer: ReactTestRenderer.ReactTestRenderer | null = null;

  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    mockedDb.getInboxMessages.mockResolvedValue([
      { id: 1, phone_number: '+34611111111', message_content: LONG_BODY, timestamp: 1760000000000, is_read: false, date_received: '' },
    ]);
  });

  afterEach(async () => {
    await act(async () => {
      renderer?.unmount();
    });
    renderer = null;
    jest.restoreAllMocks();
  });

  it('expands a message of more than 3 lines on tap and collapses it on the next tap', async () => {
    await act(async () => {
      renderer = ReactTestRenderer.create(<InboxScreen />);
    });
    const body = () => renderer!.root.findAllByType(Text).find(t => t.props.children === LONG_BODY)!;
    const toggle = () => renderer!.root.findAllByType(TouchableOpacity).find(t => t.findAllByType(Text).includes(body()))!;

    expect(body().props.numberOfLines).toBe(3);

    await act(async () => {
      toggle().props.onPress();
    });
    expect(body().props.numberOfLines).toBeUndefined();

    await act(async () => {
      toggle().props.onPress();
    });
    expect(body().props.numberOfLines).toBe(3);
  });

  it('keeps the quarantine button', async () => {
    await act(async () => {
      renderer = ReactTestRenderer.create(<InboxScreen />);
    });

    expect(renderer!.root.findAllByType(Text).some(t => t.props.children === '⚠️ Mover a Cuarentena')).toBe(true);
  });
});
