ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS guest_until timestamptz,
 ADD COLUMN IF NOT EXISTS session_version integer DEFAULT 0 NOT NULL,
 ADD COLUMN IF NOT EXISTS recovery_hash text;
ALTER TABLE "Orders" ADD COLUMN IF NOT EXISTS trail_percent numeric(6,2),
 ADD COLUMN IF NOT EXISTS trail_peak numeric(15,2);
CREATE TABLE watchlist(owner uuid REFERENCES "Users"(id),symbol text REFERENCES "Stocks"(stock_symbol),PRIMARY KEY(owner,symbol));
INSERT INTO watchlist SELECT DISTINCT u.id,s.stock_symbol FROM "Users" u JOIN "Stocks" s ON s.stock_symbol=ANY(string_to_array(u.wishlist,','));
-- Preserve legacy import compatibility without maintaining a second portfolio.
CREATE TABLE positions_cutover AS SELECT * FROM holdings;
DROP TRIGGER project_holdings ON holdings;
DROP TRIGGER initial_positions ON "Users";
UPDATE "Users" SET owned_stocks='[]';
CREATE FUNCTION consume_positions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF json_array_length(NEW.owned_stocks)>0 THEN
   INSERT INTO holdings SELECT NEW.id,symbol,quantity,coalesce(total_cost_paise,round(coalesce(average_cost,0)*100)*quantity)
   FROM json_to_recordset(NEW.owned_stocks) AS h(symbol text,quantity int,total_cost_paise bigint,average_cost numeric)
   ON CONFLICT(user_id,symbol) DO UPDATE SET quantity=excluded.quantity,total_cost_paise=excluded.total_cost_paise;
   UPDATE "Users" SET owned_stocks='[]' WHERE id=NEW.id;
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER ingest_positions AFTER INSERT OR UPDATE OF owned_stocks ON "Users" FOR EACH ROW EXECUTE FUNCTION consume_positions();
CREATE TABLE valuations(owner uuid REFERENCES "Users"(id),sampled timestamptz DEFAULT now(),equity numeric(18,2),PRIMARY KEY(owner,sampled));
CREATE TABLE sessions(id uuid PRIMARY KEY,owner uuid REFERENCES "Users"(id),expires timestamptz NOT NULL);
CREATE TABLE book_events(seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,symbol text,order_id uuid REFERENCES "Orders"(order_id), active boolean, at_time timestamptz DEFAULT now());
CREATE INDEX book_delta ON book_events(symbol,seq);
CREATE FUNCTION book_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
INSERT INTO book_events(symbol,order_id,active) VALUES(NEW.stock_symbol,NEW.order_id,NEW.status IN ('pending','partially_filled'));
RETURN NEW;
END $$;
CREATE TRIGGER record_book AFTER INSERT OR UPDATE ON "Orders" FOR EACH ROW EXECUTE FUNCTION book_change();
CREATE TABLE book_snapshot(symbol text PRIMARY KEY REFERENCES "Stocks"(stock_symbol), cursor_id bigint, ids uuid[]);
-- Opening balances are the only trusted cutover. Later movements must match independent records.
CREATE TABLE cash_opening(owner uuid PRIMARY KEY REFERENCES "Users"(id), amount numeric);
INSERT INTO cash_opening SELECT w.user_id,w.balance+w.reserved_balance
 -coalesce((SELECT sum(amount) FROM "Payments" WHERE user_id=w.user_id AND status IN ('demo.succeeded','payment_intent.succeeded')),0)
 +coalesce((SELECT sum(total_value) FROM "Transactions" WHERE buy_user_id=w.user_id),0)
 -coalesce((SELECT sum(total_value) FROM "Transactions" WHERE sell_user_id=w.user_id),0)
 FROM "DematAccounts" w;
CREATE FUNCTION tag_opening() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN PERFORM set_config('tp.source','opening:'||NEW.user_id::text,true);RETURN NEW;END $$;
CREATE TRIGGER tag_opening BEFORE INSERT ON "DematAccounts" FOR EACH ROW EXECUTE FUNCTION tag_opening();
CREATE FUNCTION opening_credit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN INSERT INTO cash_opening VALUES(NEW.user_id,NEW.balance+NEW.reserved_balance); RETURN NEW; END $$;
CREATE TRIGGER record_opening AFTER INSERT ON "DematAccounts" FOR EACH ROW EXECUTE FUNCTION opening_credit();
ALTER TABLE journal ADD COLUMN source text;
ALTER TABLE journal ALTER COLUMN source SET DEFAULT coalesce(nullif(current_setting('tp.source',true),''),'unclassified');
INSERT INTO schema_migrations(version) VALUES ('003_demo');
INSERT INTO book_events(symbol,order_id,active) SELECT stock_symbol,order_id,true FROM "Orders" WHERE status IN ('pending','partially_filled');
