import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Alert, AppState, DeviceEventEmitter, Linking } from 'react-native';
import { DashboardScreen } from '../src/screens/DashboardScreen';
import { databaseService } from '../src/services/DatabaseService';
import { PermissionsService } from '../src/services/PermissionsService';

const mockNavigate = jest.fn();
const mockRemoveFocus = jest.fn();
const mockNavigation = { navigate: mockNavigate, addListener: () => mockRemoveFocus };
jest.mock('@react-navigation/native', () => ({ useNavigation: () => mockNavigation }));
jest.mock('../src/services/DatabaseService', () => ({
  databaseService: {
    getQuarantinedCount: jest.fn(),
    getBlockedSMSCount: jest.fn(),
    getSpamNumbersCount: jest.fn(),
    getDebugStats: jest.fn(),
  },
}));
jest.mock('../src/services/PermissionsService', () => ({
  PermissionsService: {
    checkSMSPermissions: jest.fn(),
    isDefaultSmsApp: jest.fn(),
    requestSMSPermissions: jest.fn(),
  },
}));

const db = databaseService as jest.Mocked<typeof databaseService>;
const permissions = PermissionsService as jest.Mocked<typeof PermissionsService>;

describe('DashboardScreen', () => {
  let renderer: ReactTestRenderer.ReactTestRenderer;
  let onAppState: (state: 'active' | 'background') => void;
  let removeAppState: jest.Mock;

  const mounted: ReactTestRenderer.ReactTestRenderer[] = [];
  const render = () => act(async () => {
    renderer = ReactTestRenderer.create(<DashboardScreen />);
    mounted.push(renderer);
  });
  const text = () => JSON.stringify(renderer.toJSON());
  const press = (id: string) => act(async () => {
    await renderer.root.findAll(n => n.props.testID === id)[0].props.onPress();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    db.getQuarantinedCount.mockResolvedValue(3);
    db.getBlockedSMSCount.mockResolvedValue(15);
    db.getSpamNumbersCount.mockResolvedValue(2);
    db.getDebugStats.mockResolvedValue({ isConnected: true, spamRules: 2, inboxCount: 4, blockedCount: 15 });
    permissions.checkSMSPermissions.mockResolvedValue(true);
    permissions.isDefaultSmsApp.mockResolvedValue(true);
    removeAppState = jest.fn();
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
      onAppState = handler as typeof onAppState;
      return { remove: removeAppState } as never;
    });
  });
  afterEach(() => {
    act(() => mounted.splice(0).forEach(r => r.unmount()));
    (globalThis as { __DEV__?: boolean }).__DEV__ = true;
    jest.restoreAllMocks();
  });

  it('says "Protegido" only with permissions and the default SMS role', async () => {
    await render();
    expect(text()).toContain('"Protegido"');

    permissions.isDefaultSmsApp.mockResolvedValue(false);
    await render();
    expect(text()).toContain('Protección parcial');
    expect(text()).not.toContain('"Protegido"');

    permissions.checkSMSPermissions.mockResolvedValue(false);
    await render();
    expect(text()).toContain('Sin protección');
  });

  it('updates the status after granting permissions and after returning from settings', async () => {
    permissions.checkSMSPermissions.mockResolvedValue(false);
    await render();
    permissions.requestSMSPermissions.mockImplementation(async () => {
      permissions.checkSMSPermissions.mockResolvedValue(true);
      return true;
    });
    await press('status-action');
    expect(text()).toContain('"Protegido"');

    permissions.checkSMSPermissions.mockResolvedValue(false);
    await act(async () => { onAppState('active'); });
    expect(text()).toContain('Sin protección');
  });

  it('opens the default apps settings from the status card', async () => {
    permissions.isDefaultSmsApp.mockResolvedValue(false);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const sendIntent = jest.spyOn(Linking, 'sendIntent').mockResolvedValue(undefined);
    await render();
    await press('status-action');
    await act(async () => { await alert.mock.calls[0][2]![1].onPress!(); });
    expect(sendIntent).toHaveBeenCalledWith('android.settings.MANAGE_DEFAULT_APPS_SETTINGS');

    sendIntent.mockRejectedValue(new Error('no activity'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    await act(async () => { await alert.mock.calls[0][2]![1].onPress!(); });
    expect(alert).toHaveBeenLastCalledWith('Configuración', expect.any(String));
  });

  it.each([
    ['quarantine-card', 'Quarantine'],
    ['blocked-counter', 'Blocked'],
    ['spam-counter', 'Blacklist'],
  ])('%s opens the %s tab', async (id, target) => {
    await render();
    await press(id);
    expect(mockNavigate).toHaveBeenCalledWith(target);
  });

  it('refreshes on STATS_UPDATED and removes every listener on unmount', async () => {
    await render();
    db.getQuarantinedCount.mockResolvedValue(1);
    await act(async () => { DeviceEventEmitter.emit('STATS_UPDATED'); });
    expect(text()).toContain('1 mensaje por revisar');

    act(() => renderer.unmount());
    mounted.length = 0;
    expect(mockRemoveFocus).toHaveBeenCalledTimes(1);
    expect(removeAppState).toHaveBeenCalledTimes(1);
    db.getQuarantinedCount.mockClear();
    DeviceEventEmitter.emit('STATS_UPDATED');
    DeviceEventEmitter.emit('SMS_BLOCKED');
    expect(db.getQuarantinedCount).not.toHaveBeenCalled();
  });

  it('shows database diagnostics only in development builds', async () => {
    await render();
    expect(text()).toContain('debug-stats');
    (globalThis as { __DEV__?: boolean }).__DEV__ = false;
    await render();
    expect(text()).not.toContain('debug-stats');
  });
});
