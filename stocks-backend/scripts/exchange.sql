ALTER TABLE "Orders" ADD COLUMN IF NOT EXISTS arrival_sequence bigint,
 ADD COLUMN IF NOT EXISTS time_in_force text,
 ADD COLUMN IF NOT EXISTS stop_price numeric(15,2),
 ADD COLUMN IF NOT EXISTS activated_at timestamptz;
CREATE SEQUENCE order_arrivals;
UPDATE "Orders" o SET reservation_price=greatest(0.01,ceil(s.current_price*85)/100) FROM "Stocks" s WHERE s.stock_symbol=o.stock_symbol AND o.order_type='sell' AND o.order_mode='market' AND o.status IN ('pending','partially_filled');
WITH ranked AS (SELECT order_id,row_number() OVER(ORDER BY created_at,order_id) AS seq FROM "Orders")
UPDATE "Orders" o SET arrival_sequence=r.seq,time_in_force=CASE WHEN order_mode='market' THEN 'IOC' ELSE 'GTC' END
FROM ranked r WHERE r.order_id=o.order_id;
SELECT setval('order_arrivals',count(*)+1,false) FROM "Orders";
ALTER TABLE "Orders" ALTER COLUMN arrival_sequence SET DEFAULT nextval('order_arrivals'),
 ALTER COLUMN arrival_sequence SET NOT NULL, ALTER COLUMN time_in_force SET NOT NULL,
 ADD CHECK(time_in_force IN ('GTC','IOC','FOK') AND (order_mode='limit' OR time_in_force!='GTC'));
CREATE UNIQUE INDEX order_fifo ON "Orders"(arrival_sequence);
CREATE INDEX live_book ON "Orders"(stock_symbol,arrival_sequence) WHERE status IN ('pending','partially_filled');
CREATE TABLE holdings(
 user_id uuid REFERENCES "Users"(id), symbol text, quantity integer NOT NULL CHECK(quantity>0),
 total_cost_paise bigint NOT NULL CHECK(total_cost_paise>=0), PRIMARY KEY(user_id,symbol));
-- Support legacy user creation/seed data. Settlement writes individual positions.
CREATE FUNCTION import_positions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN NEW; END IF;
 DELETE FROM holdings WHERE user_id=NEW.id;
 INSERT INTO holdings SELECT NEW.id,symbol,quantity,coalesce(total_cost_paise,round(coalesce(average_cost,0)*100)*quantity)
 FROM json_to_recordset(NEW.owned_stocks) AS h(symbol text,quantity int,total_cost_paise bigint,average_cost numeric);
 RETURN NEW;
END $$;
CREATE TRIGGER initial_positions AFTER INSERT OR UPDATE OF owned_stocks ON "Users" FOR EACH ROW EXECUTE FUNCTION import_positions();
UPDATE "Users" SET owned_stocks=owned_stocks;
CREATE TABLE journal(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id uuid REFERENCES "Users"(id),
 event_tx bigint NOT NULL DEFAULT txid_current(), posted_at timestamptz DEFAULT now(),
 available bigint NOT NULL,reserved bigint NOT NULL,clearing bigint NOT NULL,
 CHECK(available+reserved+clearing=0));
CREATE INDEX journal_owner ON journal(user_id);
CREATE FUNCTION wallet_post() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE a bigint; r bigint;
BEGIN
 a:=(NEW.balance-coalesce(OLD.balance,0))*100;
 r:=(NEW.reserved_balance-coalesce(OLD.reserved_balance,0))*100;
 IF a<>0 OR r<>0 THEN INSERT INTO journal(user_id,available,reserved,clearing) VALUES(NEW.user_id,a,r,-a-r); END IF;
 RETURN NEW;
END $$;
INSERT INTO journal(user_id,available,reserved,clearing)
 SELECT user_id,balance*100,reserved_balance*100,-(balance+reserved_balance)*100 FROM "DematAccounts";
CREATE TRIGGER wallet_journal AFTER INSERT OR UPDATE ON "DematAccounts" FOR EACH ROW EXECUTE FUNCTION wallet_post();
CREATE FUNCTION immutable_post() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Append compensating postings instead'; END $$;
CREATE TRIGGER immutable_journal BEFORE UPDATE OR DELETE ON journal FOR EACH ROW EXECUTE FUNCTION immutable_post();
CREATE TABLE matching_outbox(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,symbol text NOT NULL,
 created_at timestamptz DEFAULT now(), retry_at timestamptz DEFAULT now(),attempts int DEFAULT 0);
CREATE INDEX due_events ON matching_outbox(retry_at,id);
CREATE FUNCTION request_match() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN INSERT INTO matching_outbox(symbol) VALUES(NEW.stock_symbol); RETURN NEW; END $$;
CREATE TRIGGER dispatch_order AFTER INSERT ON "Orders" FOR EACH ROW EXECUTE FUNCTION request_match();
INSERT INTO matching_outbox(symbol) SELECT DISTINCT stock_symbol FROM "Orders" WHERE status IN ('pending','partially_filled');
INSERT INTO schema_migrations(version) VALUES ('002_order_book');
-- Legacy read projection for profile clients.
CREATE FUNCTION project_positions() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner_id uuid:=coalesce(NEW.user_id,OLD.user_id);
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN NULL; END IF;
 UPDATE "Users" SET owned_stocks=(SELECT coalesce(json_agg(json_build_object('symbol',symbol,'quantity',quantity,
 'total_cost_paise',total_cost_paise,'average_cost',round(total_cost_paise::numeric/quantity/100,2)) ORDER BY symbol),'[]')
 FROM holdings WHERE user_id=owner_id) WHERE id=owner_id;
 RETURN NULL;
END $$;
CREATE TRIGGER project_holdings AFTER INSERT OR UPDATE OR DELETE ON holdings FOR EACH ROW EXECUTE FUNCTION project_positions();
CREATE INDEX outbox_symbol ON matching_outbox(symbol);
CREATE INDEX recent_executions ON "Transactions"(created_at);
CREATE INDEX recent_orders ON "Orders"(created_at);
