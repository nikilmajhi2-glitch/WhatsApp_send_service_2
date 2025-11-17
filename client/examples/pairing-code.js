const WhatsAppClient = require('../WhatsAppClient');
const readline = require('readline');

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

console.log('\n═══════════════════════════════════════════════════════════════════');
console.log('🚀 WhatsApp Pairing Code Test Client');
console.log('═══════════════════════════════════════════════════════════════════');
console.log('ℹ️  This will generate a random pairing code from WhatsApp');
console.log('ℹ️  Make sure the server is running before proceeding');
console.log('═══════════════════════════════════════════════════════════════════\n');

const client = new WhatsAppClient();

let pairingInProgress = false;

client.on('connected', () => {
  console.log('✓ Connected to WhatsApp service\n');
  
  rl.question('Enter your phone number (with country code, e.g., 919668154832): ', (phoneNumber) => {
    // Clean the phone number
    const cleanPhone = phoneNumber.replace(/[^\d]/g, '');
    
    // Validate phone number
    if (!cleanPhone || cleanPhone.length < 10) {
      console.error('✗ Invalid phone number format');
      console.error('  Example: 919668154832 (country code + number)');
      rl.close();
      process.exit(1);
      return;
    }
    
    console.log(`\n📱 Requesting pairing code for: ${cleanPhone}`);
    console.log('⏳ Please wait...\n');
    
    pairingInProgress = true;
    client.requestPairingCode(cleanPhone);
    
    // Timeout after 30 seconds if no pairing code received
    setTimeout(() => {
      if (pairingInProgress) {
        console.error('\n✗ Timeout: No pairing code received after 30 seconds');
        console.error('  Check if the server is running and properly configured');
        rl.close();
        process.exit(1);
      }
    }, 30000);
  });
});

client.on('pairing_code', (data) => {
  pairingInProgress = false;
  
  console.log('\n═══════════════════════════════════════════════════════════════════');
  console.log('✅ PAIRING CODE GENERATED');
  console.log('═══════════════════════════════════════════════════════════════════');
  console.log(`📱 Code: ${data.code}`);
  console.log(`📞 Phone: ${data.phoneNumber}`);
  console.log('═══════════════════════════════════════════════════════════════════');
  console.log('\n📋 Steps to complete pairing:');
  console.log('  1. Open WhatsApp on your phone');
  console.log('  2. Go to Settings → Linked Devices');
  console.log('  3. Tap "Link a Device"');
  console.log('  4. Tap "Link with Phone Number Instead"');
  console.log(`  5. Enter your phone number: ${data.phoneNumber}`);
  console.log(`  6. Enter the code: ${data.code}`);
  console.log('\n⏳ Waiting for pairing confirmation...');
  console.log('   (This may take up to 60 seconds)\n');
});

client.on('status', (data) => {
  if (data.connected && data.user) {
    console.log('\n═══════════════════════════════════════════════════════════════════');
    console.log('✅ SUCCESSFULLY PAIRED!');
    console.log('═══════════════════════════════════════════════════════════════════');
    console.log(`  👤 Name: ${data.user.name || 'N/A'}`);
    console.log(`  📱 ID: ${data.user.id}`);
    console.log('═══════════════════════════════════════════════════════════════════\n');
    console.log('🎉 You can now use the WhatsApp service!\n');
    
    rl.close();
    setTimeout(() => process.exit(0), 2000);
  } else if (!data.connected) {
    console.log('\n⚠️  Connection status changed: Disconnected');
  }
});

client.on('error', (data) => {
  console.error('\n═══════════════════════════════════════════════════════════════════');
  console.error('❌ ERROR OCCURRED');
  console.error('═══════════════════════════════════════════════════════════════════');
  console.error(`  Message: ${data.message || 'Unknown error'}`);
  console.error('═══════════════════════════════════════════════════════════════════\n');
  
  if (data.message && data.message.includes('Connection Failure')) {
    console.error('💡 Troubleshooting tips:');
    console.error('  1. Make sure you cleared auth state: rm -rf auth_info_baileys/');
    console.error('  2. Check your internet connection');
    console.error('  3. Try using QR code instead: npm start');
    console.error('  4. Consider switching to official Baileys library\n');
  }
  
  rl.close();
  process.exit(1);
});

client.on('disconnected', () => {
  console.log('\n⚠️  Disconnected from WhatsApp service');
  if (!pairingInProgress) {
    rl.close();
    process.exit(0);
  }
});

// Handle Ctrl+C gracefully
process.on('SIGINT', () => {
  console.log('\n\n⚠️  Interrupted by user');
  rl.close();
  client.close();
  process.exit(0);
});

// Handle unexpected errors
process.on('uncaughtException', (error) => {
  console.error('\n❌ Uncaught Exception:', error.message);
  rl.close();
  client.close();
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('\n❌ Unhandled Rejection:', reason);
  rl.close();
  client.close();
  process.exit(1);
});