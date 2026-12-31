import { PermissionsAndroid, Platform, Alert, Linking, NativeModules } from 'react-native';

export class PermissionsService {
  static async requestSMSPermissions(): Promise<boolean> {
    if (Platform.OS !== 'android') return false;

    try {
      const permissions = [
        PermissionsAndroid.PERMISSIONS.RECEIVE_SMS,
        PermissionsAndroid.PERMISSIONS.READ_SMS,
        PermissionsAndroid.PERMISSIONS.READ_CONTACTS,
      ];

      // Add Notification permission for Android 13+
      if (Platform.Version >= 33) {
        permissions.push(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
      }

      const granted = await PermissionsAndroid.requestMultiple(permissions);

      const allGranted = Object.values(granted).every(
        permission => permission === PermissionsAndroid.RESULTS.GRANTED
      );

      if (!allGranted) {
        Alert.alert(
          'Permisos Requeridos',
          'SMS Guardian necesita permisos de SMS y contactos para funcionar correctamente.',
          // Android stops showing its dialog after repeated denials: settings is then the only way
          [{ text: 'Ahora no', style: 'cancel' }, { text: 'Abrir ajustes', onPress: () => Linking.openSettings() }]
        );
      }

      return allGranted;
    } catch (error) {
      console.error('Error requesting SMS permissions:', error);
      return false;
    }
  }

  static async checkSMSPermissions(): Promise<boolean> {
    if (Platform.OS !== 'android') return false;

    try {
      const receiveGranted = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECEIVE_SMS);
      const readGranted = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_SMS);
      const contactsGranted = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_CONTACTS);

      return receiveGranted && readGranted && contactsGranted;
    } catch (error) {
      console.error('Error checking SMS permissions:', error);
      return false;
    }
  }

  static async isDefaultSmsApp(): Promise<boolean> {
    if (Platform.OS !== 'android') return false;

    try {
      return await NativeModules.SMSModule.checkIsDefaultSmsApp();
    } catch (error) {
      console.error('Error checking default SMS app:', error);
      return false;
    }
  }

  static async checkContactsPermission(): Promise<boolean> {
    if (Platform.OS !== 'android') return true;

    try {
      const result = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.READ_CONTACTS
      );
      return result;
    } catch (error) {
      console.error('Error checking contacts permission:', error);
      return false;
    }
  }

  static async requestContactsPermission(): Promise<boolean> {
    if (Platform.OS !== 'android') return true;

    try {
      const granted = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.READ_CONTACTS,
        {
          title: 'Permisos de Contactos',
          message: 'SMS Guardian necesita acceso a tus contactos para la lista blanca',
          buttonNeutral: 'Preguntar después',
          buttonNegative: 'Cancelar',
          buttonPositive: 'Aceptar',
        }
      );
      return granted === PermissionsAndroid.RESULTS.GRANTED;
    } catch (error) {
      console.error('Error requesting contacts permission:', error);
      return false;
    }
  }


}