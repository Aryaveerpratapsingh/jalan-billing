#!/bin/bash
# usage: run_chain.sh dbname with_v5(0/1)
D=$(cd "$(dirname "$0")/../database" && pwd)
P="psql -h /tmp/jfmpg -p 55432 -U postgres"
$P -d postgres -qc "drop database if exists $1" ; $P -d postgres -qc "create database $1"
r(){ $P -d $1 -v ON_ERROR_STOP=1 -q -f $2 > /tmp/$1_$(basename $2).out 2>&1 || { echo "FAILED $2"; tail -5 /tmp/$1_$(basename $2).out; exit 1; }; }
r $1 00_supabase_stub.sql; r $1 $D/01_schema.sql; r $1 $D/02_dummy_data.sql; r $1 $D/04_v2_discount_and_customers.sql; r $1 11_tests_v2.sql
r $1 $D/05_v3_types_and_billed_by.sql; r $1 12_tests_v3.sql; r $1 $D/06_v4_operations.sql
if [ "$2" -ge 1 ]; then r $1 $D/07_v5_users_and_roles.sql; fi
r $1 13_tests_v4.sql
if [ "$2" -ge 1 ]; then r $1 14_tests_v5.sql; fi
if [ "$2" -ge 2 ]; then r $1 $D/08_v6_pos_devices_and_reports.sql; r $1 15_tests_v6.sql; fi
if [ "$2" -ge 3 ]; then r $1 $D/09_v7_insights.sql; r $1 16_tests_v7.sql; fi
if [ "$2" -ge 4 ]; then r $1 $D/10_v7b_links.sql; r $1 16_tests_v7.sql; fi
if [ "$2" -ge 5 ]; then r $1 $D/11_v8_daily_bill_no.sql; r $1 17_tests_v8.sql; fi
if [ "$2" -ge 6 ]; then r $1 $D/12_v9_gst.sql; r $1 18_tests_v9.sql; fi
if [ "$2" -ge 7 ]; then r $1 $D/13_v10_products.sql; r $1 19_tests_v10.sql; fi
if [ "$2" -ge 8 ]; then r $1 $D/14_v11_gst_switch.sql; r $1 20_tests_v11.sql; fi
if [ "$2" -ge 9 ]; then r $1 $D/15_v11b_hardening.sql; fi
echo "chain ok"
