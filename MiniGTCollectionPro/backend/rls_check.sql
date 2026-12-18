\set ON_ERROR_STOP 0
-- Supabase は public のテーブルに authenticated への権限を既定で与えるので、それを再現
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage on all sequences in schema public to authenticated;
revoke delete on sale_records from authenticated;

insert into auth.users values ('11111111-1111-1111-1111-111111111111'), ('22222222-2222-2222-2222-222222222222');
insert into products (product_number, normalized_number, name) values ('MGT01335-R','MGT01335R','A'), ('MGT01335-L','MGT01335L','B');
\echo '--- T1: 同じ正規化キーは拒否されるはず'
insert into products (product_number, normalized_number, name) values ('mgt01335r','MGT01335R','dup');
\echo '--- T2: JAN 重複は許可されるはず'
update products set jan='4901234567894';
select count(*) as jan_dup_rows from products where jan='4901234567894';
\echo '--- T3: 1/64 未確認の正式登録は拒否されるはず'
update products set catalog_state='confirmed' where normalized_number='MGT01335R';

set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111', false);
insert into owned_units (unit_id, product_id, purchase_price) select gen_random_uuid(), product_id, 1800 from products limit 1;
insert into sale_records (sale_id, unit_id, sale_price, sold_at) select gen_random_uuid(), unit_id, 3000, current_date from owned_units;
\echo '--- T4: 一般ユーザーは商品マスタに書けないはず'
insert into products (product_number, normalized_number, name) values ('X','X','x');
\echo '--- T5: 売却記録は削除できないはず'
delete from sale_records;
\echo '--- T6: 他人を owner にした登録は拒否されるはず'
insert into owned_units (unit_id, owner_id, product_id) select gen_random_uuid(), '22222222-2222-2222-2222-222222222222', product_id from products limit 1;

select set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222', false);
\echo '--- T7: ユーザー2からはユーザー1の所有・売却が見えないはず（0,0）'
select (select count(*) from owned_units) as units_visible, (select count(*) from sale_records) as sales_visible;
\echo '--- T8: ユーザー2はユーザー1の所有を更新できないはず（UPDATE 0）'
update owned_units set memo='hacked';
\echo '--- T9: マスタは読めるはず（2）'
select count(*) from products;
reset role;
select count(*) as user1_units_total, max(memo) as memo from owned_units;
