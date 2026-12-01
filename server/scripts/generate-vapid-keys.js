import webpush from 'web-push';

const keys = webpush.generateVAPIDKeys();

console.log('\nAdd these two lines to server/.env to enable background push alerts:\n');
console.log(`VAPID_PUBLIC_KEY=${keys.publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${keys.privateKey}`);
console.log('\n(The client fetches the public key from the server automatically — nothing to paste on the client side.)\n');
