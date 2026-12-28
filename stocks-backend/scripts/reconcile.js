require('dotenv').config({ path: process.env.ENV_FILE || './config.env' });
async function reconcile(sequelize) {
  const [errors] = await sequelize.query(`
 WITH movement AS (
 SELECT owner, amount FROM cash_opening UNION ALL
 SELECT user_id, amount FROM "Payments" WHERE status IN ('demo.succeeded','payment_intent.succeeded') UNION ALL
 SELECT sell_user_id,total_value-sell_fee FROM "Transactions" UNION ALL SELECT buy_user_id,-total_value-buy_fee FROM "Transactions"
 ), expected AS (SELECT owner,sum(amount) amount FROM movement GROUP BY owner),
 totals AS (SELECT user_id,sum(available) a,sum(reserved) r FROM journal GROUP BY user_id),
 buys AS (SELECT "user" uid,sum(reserved_value) amount FROM "Orders" WHERE order_type='buy' AND status IN ('pending','partially_filled') GROUP BY "user"),
 sells AS (SELECT "user" uid,stock_symbol symbol,sum(quantity-filled_quantity) qty FROM "Orders" WHERE order_type='sell' AND status IN ('pending','partially_filled') GROUP BY "user",stock_symbol),
 fills AS (SELECT order_id,sum(quantity) qty,sum(total_value) cost FROM (
 SELECT buy_order_id order_id,quantity,total_value FROM "Transactions" UNION ALL
 SELECT sell_order_id,quantity,total_value FROM "Transactions") x GROUP BY order_id)
 SELECT 'cash' problem,w.user_id::text ref FROM "DematAccounts" w LEFT JOIN totals USING(user_id)
 LEFT JOIN buys b ON b.uid=w.user_id
 WHERE w.balance*100<>coalesce(a,0) OR w.reserved_balance*100<>coalesce(r,0) OR w.reserved_balance<>coalesce(b.amount,0)
 UNION ALL SELECT 'unexplained cash',w.user_id::text FROM "DematAccounts" w LEFT JOIN expected e ON e.owner=w.user_id WHERE w.balance+w.reserved_balance IS DISTINCT FROM e.amount
 UNION ALL SELECT 'unlinked posting',id::text FROM journal WHERE source='unclassified'
 UNION ALL SELECT 'shares',uid::text FROM sells s LEFT JOIN holdings h ON s.uid=h.user_id AND s.symbol=h.symbol WHERE s.qty>coalesce(h.quantity,0)
 UNION ALL SELECT 'execution',o.order_id::text FROM "Orders" o LEFT JOIN fills f USING(order_id)
 WHERE o.filled_quantity<>coalesce(f.qty,0) OR o.total_value<>coalesce(f.cost,0)
 UNION ALL SELECT 'clearing',j.source FROM journal j LEFT JOIN "Transactions" t ON j.source='fill:'||t.execution_key
 WHERE j.source LIKE 'fill:%' GROUP BY j.source HAVING sum(j.clearing) IS DISTINCT FROM max((t.buy_fee+t.sell_fee)*100)
 UNION ALL SELECT 'fees',t.execution_key FROM "Transactions" t JOIN "Orders" b ON b.order_id=t.buy_order_id JOIN "Orders" s ON s.order_id=t.sell_order_id
 WHERE t.buy_fee<>round(t.price*b.fee_bps/10000,2)*t.quantity OR t.sell_fee<>round(t.price*s.fee_bps/10000,2)*t.quantity`);
  return errors;
}
if (require.main === module) {
  const { sequelize } = require('../services/db');
  reconcile(sequelize)
    .then((errors) => {
      console.log(JSON.stringify({ errors }));
      if (errors.length) process.exitCode = 1;
    })
    .catch((e) => {
      console.error(e.message);
      process.exitCode = 1;
    })
    .finally(() => sequelize.close());
}
module.exports = reconcile;
