-- Run once as MySQL root:  mysql -u root -p < deploy/mysql-setup.sql
-- Replace the password before running.
CREATE DATABASE IF NOT EXISTS turfzone CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'turfzone'@'localhost' IDENTIFIED BY 'CHANGE_ME_STRONG_PASSWORD';
GRANT ALL PRIVILEGES ON turfzone.* TO 'turfzone'@'localhost';
-- Test runs (pytest with TEST_DB=mysql) create and drop test_turfzone:
GRANT ALL PRIVILEGES ON test_turfzone.* TO 'turfzone'@'localhost';
FLUSH PRIVILEGES;
