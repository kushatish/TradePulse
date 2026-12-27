// Claim work in short transactions. A worker crash makes a claim eligible again after its lease.
async function recover(sequelize, match) {
  const [rows] = await sequelize.query(`WITH due AS (
 SELECT id FROM matching_outbox WHERE retry_at<=now() ORDER BY retry_at,id LIMIT 128 FOR UPDATE SKIP LOCKED)
 UPDATE matching_outbox m SET retry_at=now()+interval '5 seconds'*least(12,1+m.attempts),attempts=m.attempts+1
 FROM due WHERE m.id=due.id RETURNING symbol`);
  const queue = [...new Set(rows.map((r) => r.symbol))];
  async function run() {
    while (queue.length) {
      const symbol = queue.shift();
      try {
        await match(symbol);
      } catch (err) {
        console.error(JSON.stringify({ event: 'symbol_retry', symbol, message: err.message }));
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, run));
}
module.exports = { recover };
