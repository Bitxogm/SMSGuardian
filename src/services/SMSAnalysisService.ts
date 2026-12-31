import { PhoneNumberReputationService, ReputationResult } from './PhoneNumberReputationService';
import { extractDomain, isShortenerHost } from '../utils/urlUtils';
import { ContactsService } from './ContactsService';
import { databaseService } from './DatabaseService';
import { APP_CONFIG, SUSPICIOUS_PATTERNS } from '../config/AppConfig';
import { URLThreatAnalyzer } from './URLThreatAnalyzer';
import { SMSMessage } from '../types/SMS';

export class SMSAnalysisService {
  static async analyzeSMS(phoneNumber: string, messageContent: string): Promise<{
    shouldBlock: boolean;
    shouldQuarantine: boolean;
    reason: string;
    threatLevel: 'safe' | 'suspicious' | 'malicious';
    suspiciousScore: number;
    reputationDetails?: { sender: ReputationResult; bodyNumbers: ReputationResult[] };
  }> {

    try {
      // 0.5. NUEVO: Análisis de Reputación del Número
      // Initialize with default safe values conforming to ReputationResult
      let reputation: ReputationResult = {
        phoneNumber,
        riskLevel: 'NEUTRAL',
        score: 0,
        isPremium: false,
        label: 'Unknown',
        details: 'Analysis not performed or failed'
      };

      try {
        reputation = PhoneNumberReputationService.analyzeNumber(phoneNumber);
      } catch (e) {
        console.warn('Reputation check failed, proceeding:', e);
      }

      // 1. Check if number is in spam database
      const spamInfo = await databaseService.isSpamNumber(phoneNumber);
      if (spamInfo) {
        return {
          shouldBlock: true,
          shouldQuarantine: true,
          reason: `Spam database: ${spamInfo.spam_type}`,
          threatLevel: 'malicious',
          suspiciousScore: Math.max(spamInfo.confidence_score || 50, reputation.score)
        };
      }

      // The user's own blacklist above always wins over the whitelist
      const isContact = await ContactsService.isInContacts(phoneNumber);

      // 2. Analyze message content
      const contentScore = this.analyzeContent(messageContent);

      // 3. NUEVO: Análisis de Reputación de Números en el Cuerpo (Vishing)
      const bodyPhoneNumbers = this.extractPhoneNumbers(messageContent);
      let bodyPhoneScore = 0;
      const bodyPhoneDetails: ReputationResult[] = [];

      for (const number of bodyPhoneNumbers) {
        // Obviar si es el mismo remitente
        const cleanBodyNum = number.replace(/\s/g, '');
        const cleanSenderNum = phoneNumber.replace(/\s/g, '');
        if (cleanBodyNum === cleanSenderNum) continue;

        const rep = PhoneNumberReputationService.analyzeNumber(number);
        bodyPhoneDetails.push(rep);
        // Si el número es sospechoso, añadimos su puntuación
        if (rep.riskLevel !== 'SAFE' && rep.riskLevel !== 'NEUTRAL') {
          bodyPhoneScore += rep.score;
        }
      }

      // 4. Check for suspicious URLs
      const urls = this.extractURLs(messageContent);
      // Links sent by a contact are private conversation: judge them offline, never send them to third parties
      const urlScore = await this.analyzeURLs(urls, isContact);

      // Contact numbers can be spoofed or their phone stolen, so they are analysed too. But people who know
      // each other talk about money and parcels: only a risky link or a known bad number counts, and the
      // message is never blocked, just quarantined.
      if (isContact) {
        const contactScore = contentScore + urlScore + bodyPhoneScore;
        const isDangerous = urlScore + bodyPhoneScore > 0 && contactScore >= APP_CONFIG.security.maliciousThreshold;
        return {
          shouldBlock: false,
          shouldQuarantine: isDangerous,
          reason: isDangerous ? 'Dangerous message from contact' : 'Contact whitelist',
          threatLevel: isDangerous ? 'suspicious' : 'safe',
          suspiciousScore: contactScore,
          reputationDetails: { sender: reputation, bodyNumbers: bodyPhoneDetails }
        };
      }

      if (urls.length === 0 && bodyPhoneNumbers.length === 0 && this.isVerificationCode(phoneNumber, messageContent)) {
        return {
          shouldBlock: false,
          shouldQuarantine: false,
          reason: 'Verification code',
          threatLevel: 'safe',
          suspiciousScore: 0,
          reputationDetails: { sender: reputation, bodyNumbers: bodyPhoneDetails }
        };
      }

      // 5. Calculate total suspicious score
      // Score = Content + URL + Reputation + BodyPhones
      const totalScore = contentScore + urlScore + reputation.score + bodyPhoneScore;
      console.log(`Final Analysis: Content(${contentScore}) + URL(${urlScore}) + Rep(${reputation.score}) + BodyPhones(${bodyPhoneScore}) = ${totalScore}`);

      // 6. Determine action based on score
      // Words alone never block: without a link, a number to call or a dangerous sender there is nothing
      // to fall for, and genuine bank notices use the same vocabulary. Those go to quarantine instead.
      const canBlock = urls.length > 0 || bodyPhoneNumbers.length > 0 || reputation.riskLevel === 'DANGEROUS';
      if (canBlock && totalScore >= APP_CONFIG.security.maliciousThreshold) {
        const primaryReason = reputation.score > 70 ? (reputation.label || 'High Risk Number') :
          bodyPhoneScore > 70 ? 'High Risk number in body' : 'High suspicious score';

        return {
          shouldBlock: true,
          shouldQuarantine: true,
          reason: primaryReason,
          threatLevel: 'malicious',
          suspiciousScore: totalScore,
          reputationDetails: {
            sender: reputation,
            bodyNumbers: bodyPhoneDetails
          }
        };
      } else if (totalScore >= APP_CONFIG.security.suspiciousThreshold) {
        const warningReason = reputation.score > 40 ? (reputation.label || 'Suspicious Number') :
          bodyPhoneScore > 40 ? 'Suspicious number in body' : 'Suspicious content';

        return {
          shouldBlock: false,
          shouldQuarantine: true,
          reason: warningReason,
          threatLevel: 'suspicious',
          suspiciousScore: totalScore,
          reputationDetails: {
            sender: reputation,
            bodyNumbers: bodyPhoneDetails
          }
        };
      }

      // DEFAULT SAFE
      return {
        shouldBlock: false,
        shouldQuarantine: false,
        reason: 'Passed security checks',
        threatLevel: 'safe',
        suspiciousScore: totalScore,
        reputationDetails: {
          sender: reputation,
          bodyNumbers: bodyPhoneDetails
        }
      };

    } catch (error) {
      console.error('Error analyzing SMS:', error);
      // FAIL OPEN: If analysis fails, let it through to Inbox (better than losing it)
      // Unless we want "Paranoid Mode", but for now, usability first.
      return {
        shouldBlock: false,
        shouldQuarantine: false,
        reason: 'Analysis error - Safe fallback',
        threatLevel: 'safe',
        suspiciousScore: 0
      };
    }
  }

  /**
   * One-time code from a service: a sender name or short number, never a personal phone, because
   * "send me the code you just received" is a scam. Callers must rule out links and phone numbers first.
   */
  private static isVerificationCode(sender: string, content: string): boolean {
    const isServiceSender = /[a-z]/i.test(sender) || /^\d{3,6}$/.test(sender.replace(/\s/g, ''));
    const text = content.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const mentionsCode = /\b(codigo|clave|code|otp|pin)\b/.test(text);
    const hasCode = /(?<!\d)\d{4,8}(?!\d)|(?<!\d)\d{3}[ -]\d{3}(?!\d)/.test(text);
    const asksForReply = /\b(responda|responde|reenvi\w*|envienos|envianos|enviame|reply|forward)\b/.test(text);
    return isServiceSender && mentionsCode && hasCode && !asksForReply;
  }

  private static analyzeContent(content: string): number {
    let score = 0;
    const lowerContent = content.toLowerCase();

    // Check suspicious patterns (Defined in AppConfig)
    SUSPICIOUS_PATTERNS.forEach(pattern => {
      const matches = lowerContent.match(pattern);
      if (matches) {
        score += matches.length * 20;
      }
    });

    // 1. Urgency and Threat words
    const urgencyWords = [
      'urgent', 'urgente', 'immediate', 'inmediato', 'hoy', 'today',
      'ahora', 'ya', 'bloqueada', 'restringida', 'caduca', 'expira',
      'vence', 'accion requerida', 'pago requerido', '48 horas'
    ];
    urgencyWords.forEach(word => {
      if (lowerContent.includes(word)) score += 20;
    });

    // 2. Financial & Bank terms
    const financialTerms = [
      'bank', 'banco', 'card', 'tarjeta', 'multa', 'fine', 'cuenta',
      'transferencia', 'transaccion', 'compra', 'importe', 'eur', 'bizum',
      'bbva', 'santander', 'caixabank', 'sabadell', 'bankinter', 'abanca', 'unicaja'
    ];
    financialTerms.forEach(term => {
      if (lowerContent.includes(term)) score += 25;
    });

    // 3. Logistics & Shipping
    const logisticsTerms = ['paquete', 'entrega', 'suspendida', 'envio', 'aduanas', 'seur', 'correos', 'fedex', 'dhl'];
    let logisticsMatches = 0;
    logisticsTerms.forEach(term => {
      if (lowerContent.includes(term)) logisticsMatches++;
    });
    if (logisticsMatches > 0) score += 25 + (logisticsMatches * 10);

    // 4. Government Agencies
    const govTerms = ['aeat', 'hacienda', 'dgt', 'multa', 'estacionamiento', 'devolucion', 'reembolso', 'seguridad social'];
    let govMatches = 0;
    govTerms.forEach(term => {
      if (lowerContent.includes(term)) govMatches++;
    });
    if (govMatches > 0) score += 30 + (govMatches * 15);

    // 5. Family Scams (Social Engineering)
    if ((lowerContent.includes('mama') || lowerContent.includes('papa')) &&
      (lowerContent.includes('movil') || lowerContent.includes('roto') || lowerContent.includes('dinero'))) {
      score += 60;
    }

    // 6. VISHING DETECTION
    const bodyPhoneNumbers = this.extractPhoneNumbers(content);
    if (bodyPhoneNumbers.length > 0) {
      console.log(`Vishing potential: ${bodyPhoneNumbers.length} phone numbers in body`);
      // High score boost if phone + financial/gov/logistics terms
      if (score > 40) {
        score += 50;
      } else {
        score += 30;
      }
    }

    return Math.min(score, 100);
  }

  public static extractURLs(text: string): string[] {
    const urlRegex = /(https?:\/\/[^\s]+|www\.[^\s]+|[a-zA-Z0-9-]+\.[a-zA-Z]{2,}[^\s]*)/gi;
    return text.match(urlRegex) || [];
  }

  public static extractPhoneNumbers(text: string): string[] {
    // Basic phone number regex (looking for 9 or more digits, with optional spaces/dashes)
    // Matches common formats like 912345678, 612 203 803, etc.
    const phoneRegex = /(?:\+34|0034|34)?[ -]?(?:6|7|8|9)(?:[ -]?\d){8}/g;
    const matches = text.match(phoneRegex) || [];
    return matches.map(m => m.trim());
  }

  private static async analyzeURLs(urls: string[], localOnly = false): Promise<number> {
    let score = 0;

    for (const url of urls) {
      // Check for URL shorteners
      const domain = extractDomain(url);
      if (isShortenerHost(domain)) {
        score += 30; // High suspicion for shorteners
      }

      try {
        const analysis = await URLThreatAnalyzer.analyzeURL(url, { localOnly });

        // A clean URL adds nothing; an unverified one only carries its local risk points
        if (analysis.verdict === 'malicious') {
          score += analysis.confidence;
        } else if (analysis.verdict === 'unverified') {
          score += analysis.localRiskScore;
        }
      } catch (error) {
        console.error('Error analyzing URL:', error);
        score += 10;
      }
    }

    return Math.min(score, 80);
  }

  static async logAnalysis(
    analysis: Awaited<ReturnType<typeof SMSAnalysisService.analyzeSMS>>,
    smsData: { phoneNumber: string; messageContent: string; timestamp: number }
  ): Promise<void> {
    if (analysis.shouldBlock) {
      // Solo bloquear si es realmente malicioso
      const smsMessage: Omit<SMSMessage, 'id'> = {
        phoneNumber: smsData.phoneNumber,
        messageContent: smsData.messageContent,
        timestamp: smsData.timestamp || Date.now(),
        isBlocked: analysis.shouldBlock,
        blockReason: analysis.reason,
        threatLevel: analysis.threatLevel,
        containsUrls: this.extractURLs(smsData.messageContent).length > 0,
        analyzedUrls: this.extractURLs(smsData.messageContent)
      };
      await databaseService.logBlockedSMS(smsMessage);
    } else if (analysis.shouldQuarantine) {
      // Usar cuarentena en lugar de blocked_sms
      const { QuarantineService } = require('./QuarantineService');
      await QuarantineService.quarantineSMS({
        phoneNumber: smsData.phoneNumber,
        messageContent: smsData.messageContent,
        timestamp: smsData.timestamp || Date.now(),
        reason: analysis.reason,
        threatLevel: analysis.threatLevel,
        urls: this.extractURLs(smsData.messageContent)
      });
    }
  }

}