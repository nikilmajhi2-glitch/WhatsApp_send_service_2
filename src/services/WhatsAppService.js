const {
  default: makeWASocket,
  DisconnectReason,
  useMultiFileAuthState,
  makeCacheableSignalKeyStore,
  fetchLatestBaileysVersion,
  proto,
} = require('baileys');

const { Boom } = require('@hapi/boom');
const config = require('../config/config');
const logger = require('../utils/logger');
const path = require('path');

class WhatsAppService {
  constructor(eventEmitter) {
    this.eventEmitter = eventEmitter;
    this.sock = null;
    this.isConnected = false;
    this.authState = null;
    this.pairingCodeRequested = false;
    this.authDir = config.whatsapp?.authDir || './auth_info_baileys';
  }
  
  async initialize({ pairing = false, phone = null, customCode = null } = {}) {
    try {
      const { version, isLatest } = await fetchLatestBaileysVersion();
      logger.info('Using WA version', { version, isLatest });
      
      this.authState = await useMultiFileAuthState(this.authDir);
      
      this.sock = makeWASocket({
        printQRInTerminal: !pairing, // Only print QR if not using pairing
        auth: {
          creds: this.authState.state.creds,
          keys: makeCacheableSignalKeyStore(this.authState.state.keys, logger),
        },
        version
      });
      
      this.sock.ev.on('connection.update', (update) => this.onConnectionUpdate(update, { pairing, phone, customCode }));
      this.sock.ev.on('creds.update', this.authState.saveCreds);
      this.sock.ev.on('messages.upsert', (m) => {
        this.eventEmitter.emit('message', m);
      });
      this.sock.ev.on('chats.update', (c) => this.eventEmitter.emit('chats.update', c));
      this.sock.ev.on('contacts.update', (c) => this.eventEmitter.emit('contacts.update', c));
      
      logger.info('WhatsApp socket initialized');
      
      // Request pairing code if needed
      if (pairing && phone && !this.sock.authState.creds.registered) {
        setTimeout(async () => {
          try {
            const code = await this.sock.requestPairingCode(phone);
            logger.info('Pairing code generated:', code);
            this.eventEmitter.emit('pairing_code', {
              code: code,
              phoneNumber: phone
            });
          } catch (error) {
            logger.error('Failed to request pairing code:', error);
            this.eventEmitter.emit('error', {
              message: `Failed to generate pairing code: ${error.message}`
            });
          }
        }, 3000);
      }
      
      return this.sock;
    } catch (error) {
      logger.error('Failed to initialize WhatsApp socket', error);
      throw error;
    }
  }
  
  async onConnectionUpdate(update, opts = {}) {
    const { connection, lastDisconnect, qr } = update;
    
    if (qr && !opts.pairing) {
      this.eventEmitter.emit('qr', qr);
    }
    
    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      logger.warn('Connection closed', { statusCode });
      this.isConnected = false;
      this.eventEmitter.emit('status', { connected: false });
      
      if (statusCode !== DisconnectReason.loggedOut) {
        setTimeout(() => this.initialize(opts), 5000);
      } else {
        logger.info('Logged out - remove auth and restart pairing if needed');
      }
    } else if (connection === 'open') {
      this.isConnected = true;
      const user = this.sock.user;
      this.eventEmitter.emit('status', {
        connected: true,
        user: {
          id: user?.id,
          name: user?.name || user?.verifiedName || user?.notify
        }
      });
      logger.info('Connected to WhatsApp');
    }
  }
  
  getSocket() {
    return this.sock;
  }
  
  isReady() {
    return this.isConnected && !!this.sock;
  }
  
  // Simple wrappers to send messages in modern formats
  async sendText(jid, text, quoted = null) {
    if (!this.isReady()) throw new Error('WhatsApp not connected');
    return this.sock.sendMessage(jid, { text }, { quoted });
  }
  
  async sendImageByUrl(jid, imageUrl, caption = '', quoted = null) {
    if (!this.isReady()) throw new Error('WhatsApp not connected');
    return this.sock.sendMessage(jid, {
      image: { url: imageUrl },
      caption
    }, { quoted });
  }
  
  async sendDocumentByUrl(jid, docUrl, fileName = 'file', caption = '', quoted = null) {
    if (!this.isReady()) throw new Error('WhatsApp not connected');
    return this.sock.sendMessage(jid, {
      document: { url: docUrl },
      fileName,
      caption
    }, { quoted });
  }
  
  async sendButtons(jid, text, buttons = [], headerType = 1, footer = '', quoted = null) {
    if (!this.isReady()) throw new Error('WhatsApp not connected');
    // buttons: [{buttonId, buttonText:{displayText}, type:1}]
    const buttonMessage = {
      text,
      footer,
      buttons,
      headerType
    };
    return this.sock.sendMessage(jid, buttonMessage, { quoted });
  }
  
  async sendInteractive(jid, interactiveObject, quoted = null) {
    if (!this.isReady()) throw new Error('WhatsApp not connected');
    // interactiveObject should follow baileys interactive message shape
    return this.sock.sendMessage(jid, interactiveObject, { quoted });
  }
  
  async sendAlbum(jid, mediaArray = [], quoted = null) {
    if (!this.isReady()) throw new Error('WhatsApp not connected');
    // mediaArray: [{ image: { url }, caption }, ...]
    return this.sock.sendMessage(jid, { media: mediaArray }, { quoted });
  }
  
  // Newsletter / Channel helper wrappers - only call if underlying sock supports them
  async newsletterCreate(...args) {
    if (!this.sock || !this.sock.newsletterCreate) throw new Error('newsletterCreate not supported by this baileys build');
    return this.sock.newsletterCreate(...args);
  }
  
  async newsletterFollow(...args) {
    if (!this.sock || !this.sock.newsletterFollow) throw new Error('newsletterFollow not supported by this baileys build');
    return this.sock.newsletterFollow(...args);
  }
  
  async newsletterReactMessage(...args) {
    if (!this.sock || !this.sock.newsletterReactMessage) throw new Error('newsletterReactMessage not supported by this baileys build');
    return this.sock.newsletterReactMessage(...args);
  }
  
  // Pairing code logic - FIXED: uses actual Baileys API
  async requestPairingCode(phoneNumber) {
    try {
      if (!this.sock) {
        throw new Error('WhatsApp socket not initialized');
      }
      
      // Clean phone number
      const cleanPhone = phoneNumber.replace(/[^0-9]/g, '');
      
      // Request pairing code from WhatsApp (generates random code)
      const code = await this.sock.requestPairingCode(cleanPhone);
      
      logger.info('Pairing code generated:', code);
      
      this.eventEmitter.emit('pairing_code', {
        code: code,
        phoneNumber: cleanPhone
      });
      
      return code;
    } catch (err) {
      logger.error('Failed to request pairing code', err);
      throw err;
    }
  }
}

module.exports = WhatsAppService;