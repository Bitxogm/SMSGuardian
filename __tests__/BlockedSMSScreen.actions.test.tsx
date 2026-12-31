import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Alert, DeviceEventEmitter, Text } from 'react-native';
import { BlockedSMSScreen } from '../src/screens/BlockedSMSScreen';
import { databaseService } from '../src/services/DatabaseService';

jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('../src/services/DatabaseService', () => ({
  databaseService: { getBlockedMessages: jest.fn(), deleteBlockedMessages: jest.fn(), addInboxSMS: jest.fn() },
}));

const db = databaseService as jest.Mocked<typeof databaseService>;
const sms = (id: number) => ({
  id,
  phone_number: `+3460000000${id}`,
  message_content: `Mensaje ${id}`,
  block_reason: 'High suspicious score',
  threat_level: 'malicious',
  timestamp: 1760000000000 + id,
});

describe('BlockedSMSScreen actions', () => {
  let renderer: ReactTestRenderer.ReactTestRenderer;
  let alert: jest.SpyInstance;
  let emit: jest.SpyInstance;
  let rows: ReturnType<typeof sms>[];
  let calls: string[];

  const find = (id: string) => renderer.root.findAll(n => n.props.testID === id);
  const fire = (id: string, event: 'onPress' | 'onLongPress' = 'onPress') =>
    act(async () => { await find(id)[0].props[event](); });
  const confirm = () => act(async () => {
    await alert.mock.calls[alert.mock.calls.length - 1][2][1].onPress();
  });
  const visibleIds = () => [7, 8, 9].filter(id => find(`message-item-${id}`).length > 0);

  beforeEach(async () => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    emit = jest.spyOn(DeviceEventEmitter, 'emit').mockImplementation(() => {});
    rows = [sms(7), sms(8), sms(9)];
    calls = [];
    db.getBlockedMessages.mockImplementation(async () => [...rows]);
    db.addInboxSMS.mockImplementation(async m => { calls.push(`inbox ${m.messageContent}`); });
    db.deleteBlockedMessages.mockImplementation(async ids => {
      calls.push(`delete ${ids.join(',')}`);
      rows = rows.filter(r => !ids.includes(r.id));
    });
    await act(async () => { renderer = ReactTestRenderer.create(<BlockedSMSScreen />); });
  });
  afterEach(() => {
    act(() => renderer.unmount());
    jest.restoreAllMocks();
  });

  it('restores one message to the inbox with its original time before removing it', async () => {
    await fire('restore-8');
    expect(alert.mock.calls[0][1]).toContain('¿Mover 1 mensaje a la Bandeja?');
    expect(calls).toEqual([]);
    await confirm();

    expect(calls).toEqual(['inbox Mensaje 8', 'delete 8']);
    expect(db.addInboxSMS).toHaveBeenCalledWith({
      phoneNumber: '+34600000008', messageContent: 'Mensaje 8', timestamp: 1760000000008,
    });
    expect(visibleIds()).toEqual([7, 9]);
    expect(emit).toHaveBeenCalledWith('STATS_UPDATED');
  });

  it('deletes only the selected messages after confirming', async () => {
    await fire('message-item-7', 'onLongPress');
    await fire('message-item-9');
    await fire('selection-delete');
    expect(alert.mock.calls[0][1]).toBe('¿Eliminar 2 mensajes? Esta acción no se puede deshacer.');
    await confirm();

    expect(db.deleteBlockedMessages.mock.calls).toEqual([[[7, 9]]]);
    expect(db.addInboxSMS).not.toHaveBeenCalled();
    expect(visibleIds()).toEqual([8]);
    expect(find('selection-bar')).toHaveLength(0);
  });

  it('keeps a message that could not be restored, selected and with a warning', async () => {
    db.addInboxSMS.mockImplementation(async m => {
      if (m.messageContent === 'Mensaje 8') throw new Error('disk I/O error');
    });
    await fire('message-item-7', 'onLongPress');
    await fire('selection-all');
    await fire('selection-restore');
    await confirm();

    expect(visibleIds()).toEqual([8]);
    expect(alert).toHaveBeenLastCalledWith('2 de 3 completados', expect.any(String));
    expect(find('selection-count')[0].findByType(Text).props.children).toBe('1 seleccionado');
  });

  it('shows an error and keeps everything when deleting fails', async () => {
    db.deleteBlockedMessages.mockRejectedValue(new Error('disk I/O error'));
    await fire('delete-7');
    await confirm();
    expect(alert).toHaveBeenLastCalledWith('Error', 'No se pudieron eliminar los mensajes.');
    expect(visibleIds()).toEqual([7, 8, 9]);
  });

  it('expands the full text on tap', async () => {
    const lines = () => find('message-item-7')[0].findAllByType(Text).find(t => t.props.children === 'Mensaje 7')!.props.numberOfLines;
    expect(lines()).toBe(3);
    await fire('message-item-7');
    expect(lines()).toBeUndefined();
  });
});
