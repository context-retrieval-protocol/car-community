-- Local development only. Creates the application's login role and the test database.
-- car_app (the group role the migrations grant rights to) is created here so the login role can join it; the first
-- migration creates it too when an operator's database does not have it yet.
CREATE ROLE car_app NOLOGIN;
CREATE ROLE car_service LOGIN PASSWORD 'car_service' IN ROLE car_app;
CREATE DATABASE car_test OWNER car;
