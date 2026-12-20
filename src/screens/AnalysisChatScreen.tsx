import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Alert
} from 'react-native';
import { RouteProp, useRoute } from '@react-navigation/native';
import { RootStackParamList } from '../navigation/types';
import { GeminiService, ChatMessage } from '../services/GeminiService';
import { createThemedStyles, useTheme } from '../theme/ThemeContext';

type AnalysisChatScreenRouteProp = RouteProp<RootStackParamList, 'AnalysisChat'>;

interface UIMessage {
  id: string;
  text: string;
  sender: 'user' | 'ai';
}

export const AnalysisChatScreen = () => {
  const { colors } = useTheme();
  const styles = useStyles();
  const route = useRoute<AnalysisChatScreenRouteProp>();
  const { phoneNumber, messageBody } = route.params;

  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const flatListRef = useRef<FlatList>(null);

  // History for the API context
  const conversationHistory = useRef<ChatMessage[]>([]);

  useEffect(() => {
    startInitialAnalysis();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startInitialAnalysis = async () => {
    setIsLoading(true);
    // Add a placeholder "system" message or just show loading state
    setMessages([
      {
        id: '1',
        text: `Analizando mensaje de ${phoneNumber}...\n\n"${messageBody}"`,
        sender: 'ai'
      }
    ]);

    try {
      const response = await GeminiService.analyzeSMS(phoneNumber, messageBody);

      const aiMessage: UIMessage = {
        id: Date.now().toString(),
        text: response,
        sender: 'ai'
      };

      setMessages(prev => [...prev, aiMessage]);

      // Init history with the prompt so follow-up questions still carry the SMS
      conversationHistory.current.push(
        { role: 'user', parts: [{ text: GeminiService.buildAnalysisPrompt(phoneNumber, messageBody) }] },
        { role: 'model', parts: [{ text: response }] }
      );

    } catch (error: any) {
      Alert.alert('Error de Conexión', `Detalles: ${error.message || 'Error desconocido'}`);
      console.error(error);
    } finally {
      setIsLoading(false);
    }
  };

  const sendMessage = async () => {
    if (!inputText.trim()) return;

    const userMsg: UIMessage = {
      id: Date.now().toString(),
      text: inputText,
      sender: 'user'
    };

    setMessages(prev => [...prev, userMsg]);
    setInputText('');
    setIsLoading(true);

    // If the initial analysis failed the history is empty: send the SMS prompt and the question as one user turn
    const userTurnText = conversationHistory.current.length === 0
      ? `${GeminiService.buildAnalysisPrompt(phoneNumber, messageBody)}\n\n${userMsg.text}`
      : userMsg.text;

    try {
      // sendMessage appends the user turn to the payload; history only stores completed exchanges
      const response = await GeminiService.sendMessage(userTurnText, conversationHistory.current);

      const aiMsg: UIMessage = {
        id: (Date.now() + 1).toString(),
        text: response,
        sender: 'ai'
      };

      setMessages(prev => [...prev, aiMsg]);

      conversationHistory.current.push(
        { role: 'user', parts: [{ text: userTurnText }] },
        { role: 'model', parts: [{ text: response }] }
      );

    } catch (error) {
      Alert.alert('Error', 'Error al enviar mensaje.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
    >
      <FlatList
        ref={flatListRef}
        data={messages}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.listContent}
        onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: true })}
        renderItem={({ item }) => (
          <View style={[
            styles.messageBubble,
            item.sender === 'user' ? styles.userBubble : styles.aiBubble
          ]}>
            <Text style={[
              styles.messageText,
              item.sender === 'user' ? styles.userText : styles.aiText
            ]}>
              {item.text}
            </Text>
          </View>
        )}
      />

      {isLoading && (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="small" color={colors.link} />
          <Text style={styles.loadingText}>Gemini está escribiendo...</Text>
        </View>
      )}

      <View style={styles.inputContainer}>
        <TextInput
          style={styles.input}
          value={inputText}
          onChangeText={setInputText}
          placeholder="Pregunta algo sobre el SMS..."
          placeholderTextColor={colors.textMuted}
        />
        <TouchableOpacity
          style={[styles.sendButton, !inputText.trim() && styles.sendButtonDisabled]}
          onPress={sendMessage}
          disabled={!inputText.trim() || isLoading}
        >
          <Text style={styles.sendButtonText}>Enviar</Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
};

const useStyles = createThemedStyles(c => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: c.background,
  },
  listContent: {
    padding: 16,
    paddingBottom: 20,
  },
  messageBubble: {
    maxWidth: '80%',
    padding: 12,
    borderRadius: 16,
    marginBottom: 12,
  },
  userBubble: {
    alignSelf: 'flex-end',
    backgroundColor: c.primary,
    borderBottomRightRadius: 4,
  },
  aiBubble: {
    alignSelf: 'flex-start',
    backgroundColor: c.surface,
    borderBottomLeftRadius: 4,
    shadowColor: c.shadow,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  messageText: {
    fontSize: 15,
    lineHeight: 22,
  },
  userText: {
    color: c.onSolid,
  },
  aiText: {
    color: c.text,
  },
  loadingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
    marginLeft: 16,
    marginBottom: 8,
  },
  loadingText: {
    marginLeft: 8,
    color: c.textMuted,
    fontSize: 12,
  },
  inputContainer: {
    flexDirection: 'row',
    padding: 12,
    backgroundColor: c.surface,
    borderTopWidth: 1,
    borderTopColor: c.border,
    alignItems: 'center',
  },
  input: {
    flex: 1,
    backgroundColor: c.surfaceMuted,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    maxHeight: 100,
    color: c.text,
    borderWidth: 1,
    borderColor: c.border,
  },
  sendButton: {
    marginLeft: 12,
    backgroundColor: c.primary,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  sendButtonDisabled: {
    backgroundColor: c.primaryDisabled,
  },
  sendButtonText: {
    color: c.onSolid,
    fontWeight: 'bold',
  },
}));
