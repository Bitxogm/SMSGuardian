import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { DarkTheme, DefaultTheme, NavigationContainer, Theme } from '@react-navigation/native';
import { DashboardScreen } from '../screens/DashboardScreen';
import { InboxScreen } from '../screens/InboxScreen';
import { WhitelistScreen } from '../screens/WhitelistScreen';
import { BlacklistScreen } from '../screens/BlacklistScreen';
import { QuarantineScreen } from '../screens/QuarantineScreen';
import { AnalysisChatScreen } from '../screens/AnalysisChatScreen';
import { BlockedSMSScreen } from '../screens/BlockedSMSScreen';
import { TabParamList, RootStackParamList } from './types';
import { Text } from 'react-native';
import { useTheme } from '../theme/ThemeContext';

const Tab = createBottomTabNavigator<TabParamList>();
const Stack = createNativeStackNavigator<RootStackParamList>();

const TabBarIcon = ({ routeName, color, size }: { routeName: string, color: string, size: number }) => {
  let iconName = '❓';
  if (routeName === 'Dashboard') iconName = '🏠';
  else if (routeName === 'Inbox') iconName = '📩';
  else if (routeName === 'Whitelist') iconName = '✅';
  else if (routeName === 'Blacklist') iconName = '⛔';
  else if (routeName === 'Quarantine') iconName = '⚠️';

  return <Text style={{ fontSize: size, color }}>{iconName}</Text>;
};

const screenOptions = ({ route }: { route: any }) => ({
  headerShown: false,
  tabBarIcon: ({ color, size }: { color: string, size: number }) => (
    <TabBarIcon routeName={route.name} color={color} size={size} />
  ),
});

const MainTabs = () => {
  return (
    <Tab.Navigator
      screenOptions={screenOptions}
    >
      <Tab.Screen name="Dashboard" component={DashboardScreen} options={{ title: 'Inicio' }} />
      <Tab.Screen name="Inbox" component={InboxScreen} options={{ title: 'Bandeja' }} />
      <Tab.Screen name="Quarantine" component={QuarantineScreen} options={{ title: 'Cuarentena' }} />
      <Tab.Screen name="Whitelist" component={WhitelistScreen} options={{ title: 'Lista blanca' }} />
      <Tab.Screen name="Blacklist" component={BlacklistScreen} options={{ title: 'Lista negra' }} />
      <Tab.Screen
        name="Blocked"
        component={BlockedSMSScreen}
        options={{
          title: 'Bloqueados',
          tabBarIcon: ({ color, size }: { color: string; size: number }) => (
            <Text style={{ fontSize: size, color }}>🚫</Text>
          ),
        }}
      />
    </Tab.Navigator>
  );
};

const AppNavigator = () => {
  const { scheme, colors } = useTheme();
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const navigationTheme: Theme = {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.link,
      background: colors.background,
      card: colors.surface,
      text: colors.text,
      border: colors.border,
    },
  };

  return (
    <NavigationContainer theme={navigationTheme}>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        <Stack.Screen name="MainTabs" component={MainTabs} />
        <Stack.Screen
          name="AnalysisChat"
          component={AnalysisChatScreen}
          options={{
            headerShown: true,
            title: '💬 Análisis IA (Gemini)',
            presentation: 'modal'
          }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
};

export default AppNavigator;
