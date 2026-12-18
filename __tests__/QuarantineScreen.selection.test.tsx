import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Alert, BackHandler, DeviceEventEmitter, Modal, Text } from 'react-native';
import { QuarantineScreen } from '../src/screens/QuarantineScreen';
import { QuarantineService } from '../src/services/QuarantineService';
import { databaseService } from '../src/services/DatabaseService';

jest.mock('@react-navigation/native', () => ({
  useIsFocused: () => true,
  useNavigation: () => ({ navigate: jest.fn() }),
}));

jest.mock('../src/services/QuarantineService', () => ({
  QuarantineService: {
    getQuarantinedSMS: jest.fn(),
    deleteQuarantinedSMS: jest.fn(),
    deleteQuarantinedSMSBatch: jest.fn(),
    markAsReviewed: jest.fn(),
  },
}));

jest.mock('../src/services/DatabaseService', () => ({
  databaseService: { addInboxSMS: jest.fn() },
}));
jest.mock('../src/services/URLThreatAnalyzer', () => ({ URLThreatAnalyzer: {} }));

const mocked = QuarantineService as jest.Mocked<typeof QuarantineService>;
const mockedDb = databaseService as jest.Mocked<typeof databaseService>;

const sms = (id: number) => ({
  id,
  phone_number: `+3460000000${id}`,
  message_content: `Mensaje ${id} en cuarentena`,
  quarantine_reason: 'Suspicious content',
  threat_level: 'suspicious',
  timestamp: 1760000000000 + id,
  contains_urls: false,
  analyzed_urls: [],
  is_reviewed: false,
  user_action: 'none' as const,
});

const MESSAGES = [sms(7), sms(8), sms(9)];

type AlertButton = { text: string; onPress?: () => unknown };

describe('QuarantineScreen multi-select', () => {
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
  const previewVisible = () => root().findByType(Modal).props.visible;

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
      renderer = ReactTestRenderer.create(<QuarantineScreen />);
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
    mocked.getQuarantinedSMS.mockResolvedValue(MESSAGES as any);
    mocked.deleteQuarantinedSMSBatch.mockResolvedValue();
    mocked.markAsReviewed.mockResolvedValue();
    mockedDb.addInboxSMS.mockResolvedValue();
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
    expect(BackHandler.addEventListener).not.toHaveBeenCalled();

    await longPress('message-item-8');

    expect(inSelectionMode()).toBe(true);
    expect(countText()).toBe('1 seleccionados');
    expect([isSelected(7), isSelected(8), isSelected(9)]).toEqual([false, true, false]);
    expect(BackHandler.addEventListener).toHaveBeenCalledWith('hardwareBackPress', expect.any(Function));
    expect(previewVisible()).toBe(false);
  });

  it('toggles messages on tap without opening the preview and leaves the mode when the last one is unselected', async () => {
    await render();
    await longPress('message-item-7');

    await press('message-item-9');
    expect(countText()).toBe('2 seleccionados');
    expect(previewVisible()).toBe(false);

    await press('message-item-9');
    expect(countText()).toBe('1 seleccionados');
    expect(isSelected(9)).toBe(false);

    await press('message-item-7');
    expect(inSelectionMode()).toBe(false);
    expect(previewVisible()).toBe(false);
    expect(backRemove).toHaveBeenCalled();
  });

  it('"Seleccionar todo" selects every loaded message and "Quitar selección" leaves the mode', async () => {
    await render();
    await longPress('message-item-7');

    await press('selection-all');
    expect(countText()).toBe('3 seleccionados');
    expect([isSelected(7), isSelected(8), isSelected(9)]).toEqual([true, true, true]);
    expect(byTestId('selection-all').findByType(Text).props.children).toBe('Quitar selección');

    await press('selection-all');
    expect(inSelectionMode()).toBe(false);
  });

  it('bulk delete asks once, deletes only the selected ids, emits STATS_UPDATED and leaves the mode', async () => {
    await render();
    await longPress('message-item-7');
    await press('message-item-9');
    mocked.getQuarantinedSMS.mockClear();

    await press('selection-delete');
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0][1]).toBe('¿Eliminar 2 mensajes? Esta acción no se puede deshacer.');
    expect(mocked.deleteQuarantinedSMSBatch).not.toHaveBeenCalled();

    await confirmLastAlert('Eliminar');

    expect(mocked.deleteQuarantinedSMSBatch).toHaveBeenCalledTimes(1);
    expect([...mocked.deleteQuarantinedSMSBatch.mock.calls[0][0]].sort()).toEqual([7, 9]);
    expect(mocked.deleteQuarantinedSMS).not.toHaveBeenCalled();
    expect(mocked.markAsReviewed).not.toHaveBeenCalled();
    expect(emitSpy).toHaveBeenCalledWith('STATS_UPDATED');
    expect(mocked.getQuarantinedSMS).toHaveBeenCalled();
    expect(inSelectionMode()).toBe(false);
  });

  it('keeps selection mode and shows an error when the bulk delete fails', async () => {
    mocked.deleteQuarantinedSMSBatch.mockRejectedValue(new Error('disk I/O error'));
    await render();
    await longPress('message-item-7');
    await press('message-item-8');

    await press('selection-delete');
    await confirmLastAlert('Eliminar');

    expect(alertSpy).toHaveBeenLastCalledWith('Error', 'No se pudieron eliminar los mensajes.');
    expect(inSelectionMode()).toBe(true);
    expect(countText()).toBe('2 seleccionados');
    expect(emitSpy).not.toHaveBeenCalledWith('STATS_UPDATED');
  });

  it('Back leaves selection mode without deleting anything', async () => {
    await render();
    await longPress('message-item-7');
    expect(backHandlers).toHaveLength(1);

    let handled: boolean | undefined;
    await act(async () => {
      handled = backHandlers[0]();
    });

    expect(handled).toBe(true);
    expect(inSelectionMode()).toBe(false);
    expect(backRemove).toHaveBeenCalled();
    expect(mocked.deleteQuarantinedSMSBatch).not.toHaveBeenCalled();
    expect(mocked.deleteQuarantinedSMS).not.toHaveBeenCalled();
  });

  it('outside selection mode a tap still opens the preview', async () => {
    await render();

    await press('message-item-8');

    expect(previewVisible()).toBe(true);
    expect(inSelectionMode()).toBe(false);
  });

  it('bulk "Es seguro" restores every message to the Inbox with its original date and leaves the mode', async () => {
    await render();
    await longPress('message-item-7');
    await press('selection-all');

    await press('selection-approve');
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0][1]).toBe('¿Marcar 3 mensajes como seguros y moverlos a la Bandeja?');
    await confirmLastAlert('Es seguro');

    expect(mockedDb.addInboxSMS.mock.calls.map(c => c[0])).toEqual(MESSAGES.map(m => ({
      phoneNumber: m.phone_number,
      messageContent: m.message_content,
      timestamp: m.timestamp,
    })));
    expect(mocked.markAsReviewed.mock.calls).toEqual([[7, 'approved'], [8, 'approved'], [9, 'approved']]);
    expect(emitSpy).toHaveBeenCalledWith('STATS_UPDATED');
    expect(inSelectionMode()).toBe(false);
  });

  it('bulk "Es seguro" reports partial failures and keeps only the failed message selected', async () => {
    mockedDb.addInboxSMS.mockImplementation(async (msg: { phoneNumber: string }) => {
      if (msg.phoneNumber === MESSAGES[1].phone_number) throw new Error('disk I/O error');
    });
    await render();
    await longPress('message-item-7');
    await press('selection-all');

    await press('selection-approve');
    await confirmLastAlert('Es seguro');

    // The failed one is never marked as reviewed, so it stays in quarantine
    expect(mocked.markAsReviewed.mock.calls).toEqual([[7, 'approved'], [9, 'approved']]);
    expect(alertSpy).toHaveBeenLastCalledWith('2 de 3 completados', expect.any(String));
    expect(emitSpy).toHaveBeenCalledWith('STATS_UPDATED');
    expect(inSelectionMode()).toBe(true);
    expect(countText()).toBe('1 seleccionados');
    expect([isSelected(7), isSelected(8), isSelected(9)]).toEqual([false, true, false]);
  });
});
