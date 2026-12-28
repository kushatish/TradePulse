// A slow browser drops its connection and recovers from the HTTP snapshot.
const channels = new Map();
let redis;
function listen(symbol, res) {
  if (!redis) {
    redis = require('./redis').duplicate();
    redis.on('message', (name, message) => {
      for (const stream of channels.get(name) || [])
        if (!stream.write('data: ' + message + '\n\n')) stream.destroy();
    });
    redis.on('error', () => {
      for (const streams of channels.values()) for (const stream of streams) stream.end();
    });
  }
  const channel = 'stock:' + symbol;
  const clients = channels.get(channel) || new Set();
  if (!clients.size) {
    channels.set(channel, clients);
    redis.subscribe(channel).catch(() => {
      for (const client of clients) client.end();
    });
  }
  clients.add(res);
  const timer = setInterval(() => {
    if (!res.write(': heartbeat\n\n')) res.destroy();
  }, 15000);
  res.once('close', () => {
    clearInterval(timer);
    clients.delete(res);
    if (!clients.size) {
      channels.delete(channel);
      redis.unsubscribe(channel).catch(() => {});
    }
  });
}
module.exports = { listen };
