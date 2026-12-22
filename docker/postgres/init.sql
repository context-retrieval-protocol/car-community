-- Local development only. Creates the application's login role, the test database and the shadow database
-- Prisma uses to check migrations.
-- car_app (the group role the migrations grant rights to) is created here so the login role can join it; the first
-- migration creates it too when an operator's database does not have it yet.
CREATE ROLE car_app NOLOGIN;
CREATE ROLE car_service LOGIN PASSWORD 'car_service' IN ROLE car_app;
CREATE DATABASE car_test OWNER car;
CREATE DATABASE car_shadow OWNER car;
