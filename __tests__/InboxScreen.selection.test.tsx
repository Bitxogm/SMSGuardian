import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Alert, BackHandler, DeviceEventEmitter, Text } from 'react-native';
import { InboxScreen } from '../src/screens/InboxScreen';
import { databaseService } from '../src/services/DatabaseService';

jest.mock('../src/services/DatabaseService', () => ({
  databaseService: {
    getInboxMessages: jest.fn(),
    deleteInboxMessages: jest.fn(),
    deleteInboxMessage: jest.fn(),
    quarantineSMS: jest.fn(),
  },
}));
jest.mock('../src/services/URLThreatAnalyzer', () => ({ URLThreatAnalyzer: {} }));

const mockedDb = databaseService as jest.Mocked<typeof databaseService>;

const message = (id: number, body: string) => ({
  id,
  phone_number: `+3460000000${id}`,
  message_content: body,
  timestamp: 1760000000000 + id,
  is_read: false,
  date_received: '',
});

const LONG_BODY = Array.from({ length: 5 }, (_, i) => `Línea ${i + 1} de un mensaje largo de la bandeja.`).join('\n');
const MESSAGES = [
  message(1, LONG_BODY),
  message(2, 'Tu pedido llega hoy: https://example.com/track'),
  message(3, 'Hola, ¿quedamos mañana?'),
];

type AlertButton = { text: string; onPress?: () => unknown };

describe('InboxScreen multi-select', () => {
  let renderer: ReactTestRenderer.ReactTestRenderer | null = null;
  let alertSpy: jest.SpyInstance;
  let emitSpy: jest.SpyInstance;
  let backHandlers: (() => boolean)[];
  let backRemove: jest.Mock;

  const root = () => renderer!.root;
  const allByTestId = (id: string) => root().findAll(n => n.props.testID === id);
  const byTestId = (id: string) => {
    const found = allByTestId(id);
    if (found.length === 0) throw new Error(`testID "${id}" not found`);
    return found[0];
  };
  const isSelected = (id: number) => byTestId(`message-item-${id}`).props.accessibilityState.selected;
  const countText = () => byTestId('selection-count').findByType(Text).props.children;
  const inSelectionMode = () => allByTestId('selection-bar').length > 0;

  const press = (id: string) => act(async () => { await byTestId(id).props.onPress(); });
  const longPress = (id: string) => act(async () => { await byTestId(id).props.onLongPress(); });

  const confirmLastAlert = async (buttonText: string) => {
    const buttons = alertSpy.mock.calls[alertSpy.mock.calls.length - 1][2] as AlertButton[];
    const button = buttons.find(b => b.text === buttonText);
    if (!button?.onPress) throw new Error(`Alert button "${buttonText}" not found`);
    await act(async () => { await button.onPress!(); });
  };

  const render = async () => {
    await act(async () => {
      renderer = ReactTestRenderer.create(<InboxScreen />);
    });
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    emitSpy = jest.spyOn(DeviceEventEmitter, 'emit').mockImplementation(() => {});
    backHandlers = [];
    backRemove = jest.fn();
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
      backHandlers.push(handler as () => boolean);
      return { remove: backRemove };
    });
    mockedDb.getInboxMessages.mockResolvedValue(MESSAGES);
    mockedDb.deleteInboxMessages.mockResolvedValue();
    mockedDb.deleteInboxMessage.mockResolvedValue();
    mockedDb.quarantineSMS.mockResolvedValue();
  });

  afterEach(async () => {
    await act(async () => {
      renderer?.unmount();
    });
    renderer = null;
    jest.restoreAllMocks();
  });

  it('enters selection mode on long press with that message selected and registers Back only then', async () => {
    await render();
    expect(inSelectionMode()).toBe(false);
    expect(BackHandler.addEventListener).not.toHaveBeenCalled();

    await longPress('message-item-2');

    expect(inSelectionMode()).toBe(true);
    expect(countText()).toBe('1 seleccionados');
    expect([isSelected(1), isSelected(2), isSelected(3)]).toEqual([false, true, false]);
    expect(BackHandler.addEventListener).toHaveBeenCalledWith('hardwareBackPress', expect.any(Function));
    expect(root().findAllByType(Text).some(t => t.props.children === '⚠️ Mover a Cuarentena')).toBe(false);
  });

  it('toggles messages on tap and leaves selection mode when the last one is unselected', async () => {
    await render();
    await longPress('message-item-1');

    await press('message-item-3');
    expect(countText()).toBe('2 seleccionados');
    expect([isSelected(1), isSelected(3)]).toEqual([true, true]);

    await press('message-item-3');
    expect(countText()).toBe('1 seleccionados');
    expect(isSelected(3)).toBe(false);

    await press('message-item-1');
    expect(inSelectionMode()).toBe(false);
    expect(backRemove).toHaveBeenCalled();
    // Tapping in selection mode never expands the message
    const body = root().findAllByType(Text).find(t => t.props.children === LONG_BODY)!;
    expect(body.props.numberOfLines).toBe(3);
  });

  it('"Seleccionar todo" selects every loaded message and "Quitar selección" leaves the mode', async () => {
    await render();
    await longPress('message-item-1');
    expect(byTestId('selection-all').findByType(Text).props.children).toBe('Seleccionar todo');

    await press('selection-all');
    expect(countText()).toBe('3 seleccionados');
    expect([isSelected(1), isSelected(2), isSelected(3)]).toEqual([true, true, true]);
    expect(byTestId('selection-all').findByType(Text).props.children).toBe('Quitar selección');

    await press('selection-all');
    expect(inSelectionMode()).toBe(false);
  });

  it('bulk delete asks once, deletes only the selected ids, emits STATS_UPDATED and leaves the mode', async () => {
    await render();
    await longPress('message-item-1');
    await press('message-item-3');
    mockedDb.getInboxMessages.mockClear();

    await press('selection-delete');
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0][1]).toBe('¿Eliminar 2 mensajes? Esta acción no se puede deshacer.');
    expect(mockedDb.deleteInboxMessages).not.toHaveBeenCalled();

    await confirmLastAlert('Eliminar');

    expect(mockedDb.deleteInboxMessages).toHaveBeenCalledTimes(1);
    expect([...mockedDb.deleteInboxMessages.mock.calls[0][0]].sort()).toEqual([1, 3]);
    expect(mockedDb.deleteInboxMessage).not.toHaveBeenCalled();
    expect(emitSpy).toHaveBeenCalledWith('STATS_UPDATED');
    expect(mockedDb.getInboxMessages).toHaveBeenCalled();
    expect(inSelectionMode()).toBe(false);
  });

  it('keeps selection mode and shows an error when the bulk delete fails', async () => {
    mockedDb.deleteInboxMessages.mockRejectedValue(new Error('disk I/O error'));
    await render();
    await longPress('message-item-1');
    await press('message-item-2');

    await press('selection-delete');
    await confirmLastAlert('Eliminar');

    expect(alertSpy).toHaveBeenLastCalledWith('Error', 'No se pudieron eliminar los mensajes.');
    expect(inSelectionMode()).toBe(true);
    expect(countText()).toBe('2 seleccionados');
    expect(emitSpy).not.toHaveBeenCalledWith('STATS_UPDATED');
  });

  it('Back leaves selection mode without deleting anything', async () => {
    await render();
    await longPress('message-item-1');
    await press('message-item-2');
    expect(backHandlers).toHaveLength(1);

    let handled: boolean | undefined;
    await act(async () => {
      handled = backHandlers[0]();
    });

    expect(handled).toBe(true);
    expect(inSelectionMode()).toBe(false);
    expect(backRemove).toHaveBeenCalled();
    expect(mockedDb.deleteInboxMessages).not.toHaveBeenCalled();
    expect(mockedDb.deleteInboxMessage).not.toHaveBeenCalled();
  });

  it('outside selection mode a tap still expands the message instead of selecting it', async () => {
    await render();
    const body = () => root().findAllByType(Text).find(t => t.props.children === LONG_BODY)!;
    expect(body().props.numberOfLines).toBe(3);

    await press('message-item-1');

    expect(body().props.numberOfLines).toBeUndefined();
    expect(inSelectionMode()).toBe(false);
  });

  it('bulk "A cuarentena" reports partial failures and keeps only the failed message selected', async () => {
    mockedDb.quarantineSMS.mockImplementation(async (sms: { phoneNumber: string }) => {
      if (sms.phoneNumber === MESSAGES[1].phone_number) throw new Error('disk I/O error');
    });
    await render();
    await longPress('message-item-1');
    await press('selection-all');

    await press('selection-quarantine');
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0][1]).toContain('3 mensajes');
    await confirmLastAlert('Mover');

    expect(mockedDb.quarantineSMS).toHaveBeenCalledTimes(3);
    expect(mockedDb.quarantineSMS).toHaveBeenCalledWith(expect.objectContaining({
      phoneNumber: MESSAGES[1].phone_number,
      reason: 'Manual Quarantine',
      urls: ['https://example.com/track'],
    }));
    expect(mockedDb.deleteInboxMessage.mock.calls.map(c => c[0])).toEqual([1, 3]);
    expect(alertSpy).toHaveBeenLastCalledWith('2 de 3 completados', expect.any(String));
    expect(emitSpy).toHaveBeenCalledWith('STATS_UPDATED');
    expect(inSelectionMode()).toBe(true);
    expect(countText()).toBe('1 seleccionados');
    expect([isSelected(1), isSelected(2), isSelected(3)]).toEqual([false, true, false]);
  });
});
